import crypto from "node:crypto";
import { isDeepStrictEqual } from 'node:util';
import type pg from "pg";
import { getPostgresPool } from "../postgres-runtime";
import type { StationDescriptionChange } from '../utils/station-description-patch';
import { assertRecoverableStation, getStreamRecoverySnapshot } from '../utils/station-health-recovery';
import { providerHealthIsNewer, PROVIDER_HEALTH_FIELDS } from '../utils/provider-health-freshness';
import { stationVisibilityFields, stationVisibilitySql, stationAvailabilitySql } from '../utils/station-visibility';
import { assessDuplicateMerge, compareDuplicateSurvivors } from '../utils/station-duplicate-policy';
import { preserveMergedStationMetadata } from '../utils/station-merge-preservation';
import { ManualStationMergeError, parseManualStationMerge, validateManualStationMergeReview, type ManualStationMergeReview } from '../utils/manual-station-merge-review';
import { allocateUniqueCatalogSlug } from './postgres-slug-store';
import { automaticNoIndexPatch, evaluateJunkStation } from '../seo/junk-station-rules';
import { STATION_SYNC_POLICY_KEY, stationIntakeEnabled } from '../utils/station-sync-policy';
import { descriptionTextSql } from './station-description-sql';
import { descriptionLocaleProtected } from '../services/description-manual-policy';

export type CatalogDocument = Record<string, any>;
export type CatalogFilter = Record<string, any>;
function syncFencedError(): Error & { code: string } {
  return Object.assign(new Error('PostgreSQL sync run is cancelled, finished or no longer authoritative'), { code: 'SYNC_FENCED' });
}
async function fenceProviderWrite(client: pg.PoolClient, syncRunId?: string): Promise<void> {
  if (!syncRunId) return;
  // Keep a shared row lock until the catalog mutation commits. A replacement
  // leader must finish fencing the old run before creating its own run; it
  // waits for in-flight writes, and all subsequent old writes fail closed.
  const result = await client.query('SELECT status,cancel_requested FROM catalog_sync_runs WHERE id=$1 FOR SHARE', [syncRunId]);
  if (!result.rowCount || result.rows[0].status !== 'running' || result.rows[0].cancel_requested) throw syncFencedError();
}
const fields: Record<string, [string, string]> = {
  _id: ["id","text"], stationuuid: ["station_uuid","text"], changeUuid: ["change_uuid","text"],
  name: ["name","text"], slug: ["slug","text"], slugAliases: ["slug_aliases","text[]"],
  redirectToSlug: ["redirect_to_slug","text"], url: ["url","text"], urlResolved: ["url_resolved","text"],
  homepage: ["homepage","text"], favicon: ["favicon","text"], country: ["country","text"],
  countryCode: ["country_code","text"], state: ["state","text"], language: ["language","text"],
  languageCodes: ["language_codes","text"], tags: ["tags_raw","text"], codec: ["codec","text"],
  bitrate: ["bitrate","integer"], hls: ["hls","boolean"], votes: ["votes","integer"],
  clickCount: ["click_count","integer"], clickTrend: ["click_trend","float8"],
  averageRating: ["average_rating","real"], totalRatings: ["total_ratings","integer"],
  lastCheckOk: ["last_check_ok","boolean"], lastCheckTime: ["last_check_time","timestamptz"],
  isListVisible: ["is_list_visible","boolean"], visibilityExpiresAt: ["visibility_expires_at","timestamptz"],
  availabilityOutcome: ["availability_outcome","text"], availabilityCheckedAt: ["availability_checked_at","timestamptz"],
  geoLat: ["latitude","float8"], geoLong: ["longitude","float8"], hasLogo: ["has_logo","boolean"],
  logoAssets: ["logo_assets","jsonb"], descriptions: ["descriptions","jsonb"],
  manualEditFields: ["manual_edit_fields","jsonb"], mediaGroupId: ["media_group_id","text"],
  isFeatured: ["is_featured","boolean"], showInGlobalPopular: ["show_in_global_popular","boolean"],
  noIndex: ["no_index","boolean"], createdAt: ["created_at","timestamptz"], updatedAt: ["updated_at","timestamptz"],
};
const forbiddenPaths = new Set(["__proto__","prototype","constructor"]);
const providerAliases: Record<string,string> = { countrycode:'countryCode',languagecodes:'languageCodes',url_resolved:'urlResolved',changeuuid:'changeUuid',lastcheckok:'lastCheckOk',lastchecktime:'lastCheckTime',geo_lat:'geoLat',geo_long:'geoLong',clickcount:'clickCount',clicktrend:'clickTrend' };
// High-volume maintenance writes have a deliberately small set-based grammar.
// Complex/nested mutations and provider/manual-field protection keep the fully
// locked document path below; they must never silently lose their safeguards.
const bulkScalarFields: Record<string,'boolean'|'string'|'date'> = {
  noIndex:'boolean', hasLogo:'boolean', isFeatured:'boolean', showInGlobalPopular:'boolean',
  redirectToSlug:'string', city:'string', tagsCheckedAt:'date', aiDescriptionSkipped:'boolean',
  logoEnrichmentAttemptedAt:'date', logoEnrichmentResult:'string',
};
type BulkMutation = { field:string; remove:boolean; value?:any };
function nativeBulkMutations(update:CatalogDocument):BulkMutation[]|null {
  if (update.$inc) return null;
  const mutations=new Map<string,BulkMutation>();
  for (const [field,value] of Object.entries(update.$set || update)) {
    if (field.startsWith('$')) continue;
    const type=bulkScalarFields[field];
    if (!type || value===undefined) return null;
    if (value!==null && !(type==='boolean' ? typeof value==='boolean' : type==='string' ? typeof value==='string' : value instanceof Date && Number.isFinite(value.getTime()))) return null;
    // Non-nullable scalar unsets/explicit nulls require default handling in persist.
    if (value===null && fields[field]?.[1]==='boolean') return null;
    mutations.set(field,{field,value,remove:false});
  }
  for (const field of Object.keys(update.$unset || {})) {
    // logoAssets has no default; clearing it does not affect tag relations.
    if ((!bulkScalarFields[field] && field!=='logoAssets') || (fields[field] && field!=='logoAssets')) return null;
    mutations.set(field,{field,remove:true});
  }
  return mutations.size ? [...mutations.values()] : null;
}
function pathParts(field: string): string[] {
  const parts = field.split(".");
  if (!parts.length || parts.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part) || forbiddenPaths.has(part))) {
    throw new Error(`Unsupported catalog field: ${field}`);
  }
  return parts;
}
export function catalogShape(row: CatalogDocument): CatalogDocument {
  const doc = { ...(row.source || {}) };
  for (const [field,[column]] of Object.entries(fields)) doc[field] = row[column];
  Object.assign(doc, stationVisibilityFields(row));
  return doc;
}

// This deliberately bounded filter language is compiled to SQL; no records are
// scanned in JavaScript and unknown operators fail instead of broadening a query.
export function compileCatalogFilter(filter: CatalogFilter, values: any[] = []): { sql: string; values: any[] } {
  const bind = (value: any) => { values.push(value); return `$${values.length}`; };
  const fieldExpression = (field: string, candidate?: any): { sql: string; type: string; exists: string } => {
    if (field === 'isListVisible') return { sql: stationVisibilitySql(), type: 'boolean', exists: 'TRUE' };
    if (field === 'availabilityStatus') return { sql: stationAvailabilitySql(), type: 'text', exists: 'TRUE' };
    if (fields[field]) {
      const [column,type] = fields[field];
      return { sql: `s.${column}`, type, exists: `s.${column} IS NOT NULL` };
    }
    const parts = pathParts(field);
    const mapped = fields[parts[0]];
    const root = mapped?.[1] === "jsonb" ? `s.${mapped[0]}` : "s.source";
    const path = bind(mapped?.[1] === "jsonb" ? parts.slice(1) : parts);
    const json = `(${root} #> ${path}::text[])`;
    const text = `(${root} #>> ${path}::text[])`;
    if (typeof candidate === "number") return { sql: `(CASE WHEN jsonb_typeof(${json})='number' THEN ${text}::numeric END)`, type: "numeric", exists: `${json} IS NOT NULL` };
    if (typeof candidate === "boolean") return { sql: `(CASE WHEN jsonb_typeof(${json})='boolean' THEN ${text}::boolean END)`, type: "boolean", exists: `${json} IS NOT NULL` };
    if (candidate instanceof Date) return { sql: `${text}::timestamptz`, type: "timestamptz", exists: `${json} IS NOT NULL` };
    if (candidate && typeof candidate === "object") return { sql: json, type: "jsonb", exists: `${json} IS NOT NULL` };
    return { sql: text, type: "text", exists: `${json} IS NOT NULL` };
  };
  const comparison = (field: string, op: string, value: any): string => {
    const expression = fieldExpression(field, value);
    if (value == null) {
      if (op === "=") return `${expression.sql} IS NULL`;
      if (op === "<>") return `${expression.sql} IS NOT NULL`;
      throw new Error("Ordered null comparison is not supported");
    }
    const candidate = expression.type === "jsonb" ? JSON.stringify(value) : value;
    if (expression.type.endsWith('[]') && !Array.isArray(value)) {
      if (!['=','<>'].includes(op)) throw new Error('Ordered scalar comparison against an array is not supported');
      const match = expression.sql === 's.slug_aliases'
        ? `${expression.sql} @> ARRAY[${bind(candidate)}]::text[]`
        : `${bind(candidate)}::${expression.type.slice(0,-2)}=ANY(${expression.sql})`;
      return op==='=' ? `(${match})` : `NOT COALESCE((${match}),FALSE)`;
    }
    const sql = `${expression.sql} ${op} ${bind(candidate)}::${expression.type}`;
    return op === "<>" ? `(${sql} OR ${expression.sql} IS NULL)` : sql;
  };
  const walk = (node: CatalogFilter): string => {
    const clauses: string[] = [];
    for (const [field, condition] of Object.entries(node)) {
      if (["$or","$and","$nor"].includes(field)) {
        if (!Array.isArray(condition)) throw new Error(`${field} must contain filters`);
        const joined = condition.map((value) => `(${walk(value)})`).join(field === "$and" ? " AND " : " OR ");
        clauses.push(field === "$nor" ? `NOT COALESCE((${joined || "FALSE"}),FALSE)` : `(${joined || (field === "$and" ? "TRUE" : "FALSE")})`);
      } else if (field.startsWith("$")) throw new Error(`Unsupported catalog operator: ${field}`);
      else if (condition instanceof RegExp) {
        if (/[^iu]/.test(condition.flags)) throw new Error("Unsupported regex flags");
        clauses.push(`${fieldExpression(field).sql} ${condition.ignoreCase ? "~*" : "~"} ${bind(condition.source)}`);
      } else if (condition && typeof condition === "object" && !(condition instanceof Date) && !Array.isArray(condition) && Object.keys(condition).some((key) => key.startsWith("$"))) {
        for (const [operator,value] of Object.entries(condition)) {
          if (operator === "$options") {
            if (!("$regex" in condition)) throw new Error("Regex options require a regex predicate");
            continue;
          }
          if (operator === "$exists") clauses.push(value ? fieldExpression(field).exists : `NOT (${fieldExpression(field).exists})`);
          else if (["$in","$nin"].includes(operator)) {
            if (!Array.isArray(value)) throw new Error(`${operator} must be an array`);
            if (!value.length) clauses.push(operator === "$in" ? "FALSE" : "TRUE");
            else clauses.push(`(${value.map((item) => comparison(field, operator === "$in" ? "=" : "<>", item)).join(operator === "$in" ? " OR " : " AND ")})`);
          } else if (operator === "$regex") {
            const options = String(condition.$options || (value instanceof RegExp ? value.flags : ""));
            if (/[^iu]/.test(options)) throw new Error("Unsupported regex flags");
            clauses.push(`${fieldExpression(field).sql} ${options.includes("i") ? "~*" : "~"} ${bind(value instanceof RegExp ? value.source : String(value))}`);
          } else if (operator === "$not") clauses.push(`NOT COALESCE((${walk({ [field]: value })}),FALSE)`);
          else {
            const ops: Record<string,string> = { $eq:"=",$ne:"<>",$gt:">",$gte:">=",$lt:"<",$lte:"<=" };
            if (!ops[operator]) throw new Error(`Unsupported catalog operator: ${operator}`);
            clauses.push(comparison(field,ops[operator],value));
          }
        }
      } else clauses.push(comparison(field,"=",condition));
    }
    return clauses.join(" AND ") || "TRUE";
  };
  return { sql: walk(filter), values };
}

export class PostgresCatalogStore {
  constructor(private readonly pool: pg.Pool = getPostgresPool()) {}
  private queryField(field: string, values: any[]): string {
    if (fields[field]) return `s.${fields[field][0]}`;
    const parts = pathParts(field), mapped = fields[parts[0]];
    values.push(mapped?.[1] === "jsonb" ? parts.slice(1) : parts);
    const root = mapped?.[1] === "jsonb" ? `s.${mapped[0]}` : "s.source";
    return `(${root} #>> $${values.length}::text[])`;
  }
  async find(filter: CatalogFilter = {}, options: { limit?: number; offset?: number; sort?: Record<string,number>; fields?: string[] } = {}): Promise<CatalogDocument[]> {
    const { sql,values } = compileCatalogFilter(filter);
    const sort = Object.entries(options.sort || { _id: 1 }).map(([key,direction]) => {
      return `${this.queryField(key,values)} ${direction < 0 ? "DESC" : "ASC"} NULLS LAST`;
    }).join(",");
    let suffix = "";
    if (options.limit !== undefined) { values.push(Math.max(0,Math.min(100_000,Math.trunc(options.limit)))); suffix += ` LIMIT $${values.length}`; }
    if (options.offset) { values.push(Math.max(0,Math.trunc(options.offset))); suffix += ` OFFSET $${values.length}`; }
    let selection = 's.*';
    if (options.fields) {
      // Keep catalogShape + nested JS selection semantics, but do not decode
      // every station's large source/descriptions for a small scalar read.
      const columns = new Set(['id','is_list_visible','visibility_expires_at','availability_outcome','availability_checked_at']);
      const sourceKeys = new Set<string>();
      for (const field of options.fields) {
        const root = pathParts(field)[0];
        if (fields[root]) columns.add(fields[root][0]);
        else sourceKeys.add(root);
      }
      selection = [...columns].map(column => `s.${column}`).join(',');
      if (sourceKeys.size) {
        // A single legacy extra must not fetch every translated description
        // again via source. Preserve absent vs JSON-null and nested semantics.
        values.push([...sourceKeys]);
        selection += `,COALESCE((SELECT jsonb_object_agg(k,s.source->k)
          FROM unnest($${values.length}::text[]) AS k WHERE s.source ? k),'{}'::jsonb) AS source`;
      }
    }
    const result = await this.pool.query(`SELECT ${selection} FROM stations s WHERE ${sql} ORDER BY ${sort}${suffix}`,values);
    return result.rows.map((row) => {
      const doc = catalogShape(row);
      if (!options.fields) return doc;
      const selected: CatalogDocument = { _id: doc._id, isListVisible: doc.isListVisible, availabilityStatus: doc.availabilityStatus };
      for (const field of options.fields) {
        const parts = pathParts(field);
        let from = doc, to = selected;
        for (const part of parts.slice(0,-1)) { from = from?.[part]; to = to[part] ||= {}; }
        if (from?.[parts.at(-1)!] !== undefined) to[parts.at(-1)!] = from[parts.at(-1)!];
      }
      return selected;
    });
  }
  /** Native, bounded global ranking. Keep the existing 200-per-country cap,
   * but rank IDs in PostgreSQL instead of ~200 serial network round trips.
   * Fetch the compact payload only after the top candidates are selected.
   */
  async globalStationCards(limit = 2000, perCountryLimit = 200): Promise<CatalogDocument[]> {
    const result = await this.pool.query(`WITH ranked AS (
        SELECT id,has_logo,votes,row_number() OVER (
          PARTITION BY country ORDER BY has_logo DESC NULLS LAST,votes DESC NULLS LAST,id ASC
        ) AS country_rank FROM stations
        WHERE (is_list_visible IS TRUE OR COALESCE(visibility_expires_at<=now(),false)) AND no_index IS DISTINCT FROM true
          AND NULLIF(btrim(country),'') IS NOT NULL
      ), winners AS (
        SELECT id,has_logo,votes FROM ranked WHERE country_rank<=$1
        ORDER BY has_logo DESC NULLS LAST,votes DESC NULLS LAST,id ASC LIMIT $2
      ) SELECT s.id,s.slug,s.name,s.url,s.url_resolved,s.favicon,s.country,s.state,
        s.votes,s.has_logo,s.tags_raw,s.codec,s.bitrate,s.logo_assets,s.no_index,s.last_check_ok,s.last_check_time,
        s.is_list_visible,s.visibility_expires_at,s.availability_outcome,s.availability_checked_at,
        CASE WHEN s.source ? 'logo' THEN jsonb_build_object('logo',s.source->'logo')
          ELSE '{}'::jsonb END AS source
      FROM winners w JOIN stations s ON s.id=w.id
      ORDER BY w.has_logo DESC NULLS LAST,w.votes DESC NULLS LAST,w.id ASC`,
      [Math.max(1,Math.min(200,Math.trunc(perCountryLimit))), Math.max(1,Math.min(2000,Math.trunc(limit)))]);
    return result.rows.map(row => ({ ...catalogShape(row), url_resolved: row.url_resolved }));
  }
  async findById(id: string): Promise<CatalogDocument | null> { return (await this.find({ _id: id }, { limit: 1 }))[0] || null; }
  async findMergedAlias(alias: string): Promise<CatalogDocument | null> {
    const result = await this.pool.query('SELECT s.* FROM station_merge_aliases a JOIN stations s ON s.id=a.station_id WHERE a.alias=$1', [alias]);
    return result.rows[0] ? catalogShape(result.rows[0]) : null;
  }
  async findOne(filter: CatalogFilter, options: { sort?: Record<string,number>; fields?: string[] } = {}): Promise<CatalogDocument | null> {
    // Alias arrays are not globally unique. A historical address with two
    // owners must never redirect according to physical row order.
    if (typeof filter.slugAliases === 'string') {
      const owners = await this.find(filter, { ...options, limit: 2 });
      return owners.length === 1 ? owners[0] : null;
    }
    return (await this.find(filter, { ...options, limit: 1 }))[0] || null;
  }
  async groupCount(field: string, filter: CatalogFilter = {}): Promise<Array<{ _id: string | null; count: number }>> {
    const { sql,values } = compileCatalogFilter(filter);
    const expression = this.queryField(field,values);
    return (await this.pool.query(`SELECT ${expression} AS _id,count(*)::integer AS count FROM stations s WHERE ${sql} GROUP BY ${expression}`, values)).rows;
  }
  async *iterate(filter: CatalogFilter = {}, options: { batchSize?: number; limit?: number; fields?: string[] } = {}): AsyncGenerator<CatalogDocument> {
    let lastId: string | undefined;
    let emitted = 0;
    const batchSize = Math.max(1, Math.min(options.batchSize || 200, 5000));
    while (options.limit === undefined || emitted < options.limit) {
      const batch = await this.find(lastId ? { $and: [filter, { _id: { $gt: lastId } }] } : filter, {
        fields: options.fields, sort: { _id: 1 }, limit: Math.min(batchSize, options.limit === undefined ? batchSize : options.limit - emitted),
      });
      if (!batch.length) return;
      for (const row of batch) { lastId = row._id; emitted++; yield row; }
    }
  }
  async *descriptionFillCandidates(phase: 'empty' | 'partial', languages: readonly string[]): AsyncGenerator<CatalogDocument> {
    let lastId = '';
    const descriptions = "(CASE WHEN jsonb_typeof(s.descriptions)='object' THEN s.descriptions ELSE '{}'::jsonb END)";
    const predicate = phase === 'empty' ? `${descriptions}='{}'::jsonb` :
      `${descriptions}<>'{}'::jsonb AND EXISTS(SELECT 1 FROM unnest($2::text[]) AS lang
        WHERE jsonb_typeof(${descriptions} #> ARRAY[lang,'full']) IS DISTINCT FROM 'string'
          OR char_length(regexp_replace(COALESCE(${descriptions} #>> ARRAY[lang,'full'],''), '^[[:space:]]+|[[:space:]]+$', '', 'g')) <= 20
          OR jsonb_typeof(${descriptions} #> ARRAY[lang,'meta']) IS DISTINCT FROM 'string'
          OR COALESCE(${descriptions} #>> ARRAY[lang,'meta'],'') !~ '[^[:space:]]')`;
    while (true) {
      // Bound scanned rows before evaluating the JSON-language predicate.
      // LIMIT after that predicate can scan the entire mostly-complete catalog
      // looking for 200 rare partials and hit the statement timeout.
      const result = await this.pool.query(`WITH page AS MATERIALIZED (
        SELECT s.* FROM stations s WHERE s.id>$1 AND no_index=false
          AND source->>'aiDescriptionSkipped' IS DISTINCT FROM 'true'
          AND manual_edit_fields->>'descriptions' IS DISTINCT FROM 'true'
        ORDER BY s.id LIMIT 200
      ) SELECT s.id AS scan_id, CASE WHEN ${predicate} THEN to_jsonb(s) ELSE NULL END AS candidate
        FROM page s ORDER BY s.id`,
        phase === 'empty' ? [lastId] : [lastId,languages]);
      if (!result.rows.length) return;
      for (const row of result.rows) {
        // Advance across complete pages too; only matching station payloads
        // cross the wire, rather than every station's 14 full descriptions.
        lastId = row.scan_id;
        if (row.candidate) yield catalogShape(row.candidate);
      }
    }
  }
  async *englishTemplateCandidates(): AsyncGenerator<CatalogDocument> {
    let lastId = '';
    while (true) {
      // Scan bounded pages and transfer only missing-English candidates, not
      // every station's complete 14-language article/source document.
      const result = await this.pool.query(`WITH page AS MATERIALIZED (
        SELECT id,name,country,country_code,state,tags_raw,language,votes,bitrate,codec,homepage,slug,
          descriptions->'en' AS english,manual_edit_fields
        FROM stations WHERE id>$1 ORDER BY id LIMIT 200
      ) SELECT id AS scan_id, CASE WHEN manual_edit_fields->>'descriptions' IS DISTINCT FROM 'true'
        AND (english IS NULL OR jsonb_typeof(english) IN ('null','object'))
        AND (NOT COALESCE(${descriptionTextSql("english->'full'")},FALSE)
          OR NOT COALESCE(${descriptionTextSql("english->'meta'")},FALSE))
        THEN (to_jsonb(page)-'english')||jsonb_build_object('descriptions',jsonb_build_object('en',english))
        ELSE NULL END AS candidate FROM page ORDER BY id`, [lastId]);
      if (!result.rows.length) return;
      for (const row of result.rows) {
        lastId = row.scan_id;
        if (row.candidate) yield catalogShape(row.candidate);
      }
    }
  }
  async claimLogo(id: string, operationId: string, folder: string, expectedFavicon?: string | null): Promise<{ favicon: string | null } | null> {
    // Queued URL processing must claim the URL it actually intends to download,
    // not a newer favicon fetched after the queued work was created. Buffer
    // uploads deliberately bind to a fresh before-image when none is supplied.
    const current = expectedFavicon === undefined ? await this.findById(id) : null;
    if (expectedFavicon === undefined && !current) return null;
    const favicon = expectedFavicon === undefined ? current!.favicon : expectedFavicon;
    const claim = await this.update({ _id: id, favicon, $or: [
      { "logoAssets.status": { $ne: "processing" } },
      { "logoAssets.lastAttempt": { $lt: new Date(Date.now() - 60 * 60 * 1000) } },
      { "logoAssets.lastAttempt": { $exists: false } },
    ] }, { $set: { "logoAssets.status": "processing", "logoAssets.folder": folder,
      "logoAssets.lastAttempt": new Date(), "logoAssets.operationId": operationId } });
    return claim.matchedCount ? { favicon } : null;
  }
  async count(filter: CatalogFilter = {}): Promise<number> {
    const { sql,values } = compileCatalogFilter(filter);
    return Number((await this.pool.query(`SELECT count(*) AS count FROM stations s WHERE ${sql}`,values)).rows[0].count);
  }
  async insertMany(documents: CatalogDocument[], options: { syncRunId?: string } = {}): Promise<CatalogDocument[]> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await fenceProviderWrite(client, options.syncRunId);
      const saved: CatalogDocument[] = [];
      if (options.syncRunId) {
        // Same lock as audited setting writes: after a pause is acknowledged,
        // even a batch already prepared by another replica cannot insert.
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`admin-setting:${STATION_SYNC_POLICY_KEY}`]);
        const policy = (await client.query('SELECT value FROM admin_settings WHERE key=$1', [STATION_SYNC_POLICY_KEY])).rows[0];
        if (!stationIntakeEnabled(policy ?? null)) {
          await client.query('COMMIT');
          return [];
        }
      }
      // Manual intake, provider batches and explicit repairs share one namespace.
      // Lock before the table and per-document locks, in maintenance order.
      // An explicit null in a restored snapshot means the station had no canonical URL.
      const needsSlug = (doc: CatalogDocument) => !doc.slug && (!!options.syncRunId || doc.slug !== null);
      if (documents.some(needsSlug)) {
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('admin-slug-assignment',0))");
      }
      if (options.syncRunId) {
        // A sync's initial blacklist snapshot is only an optimization. Serialize
        // this short insert transaction with live blacklist changes as well.
        // Station-table lock comes first, matching snapshot/restore lock order.
        await client.query('LOCK TABLE stations IN ROW EXCLUSIVE MODE');
        await client.query('LOCK TABLE station_blacklist IN SHARE MODE');
      }
      // Acquire both uniqueness locks in one stable order, including UUIDs.
      // Overlapping batches must never deadlock by claiming keys in input order.
      const keys = [...new Set(documents.flatMap((doc) => [
        `uuid:${doc.stationuuid}`, `content:${JSON.stringify([doc.name,doc.url,doc.countryCode || ""])}`,
      ]))].sort();
      for (const key of keys) await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))", [key]);
      for (const input of documents) {
        // Dedup races across sync replicas are prevented by the sync leader
        // lock; the content-key lock also covers direct native insert callers.
        const doc: CatalogDocument = { ...input, _id: input._id || crypto.randomBytes(12).toString("hex") };
        // Merge archives ban the removed UUID, not the shared live endpoint.
        // An explicit admin blacklist remains a URL-wide ban.
        if (options.syncRunId && (await client.query(`SELECT 1 FROM station_blacklist WHERE station_uuid=$1
          OR (url=$2 AND NULLIF(source#>>'{mergeAudit,survivorId}','') IS NULL) LIMIT 1`,[doc.stationuuid,doc.url])).rowCount) continue;
        const duplicate = await client.query("SELECT id FROM stations WHERE station_uuid=$1 OR (name=$2 AND url=$3 AND COALESCE(country_code,'')=$4) LIMIT 1", [doc.stationuuid,doc.name,doc.url,doc.countryCode || ""]);
        if (duplicate.rowCount) continue;
        if (needsSlug(input)) {
          doc.slug = await allocateUniqueCatalogSlug(client, 'stations', doc._id, doc.name, doc);
        }
        if (options.syncRunId && !input.slug) {
          // Collision suffixes can affect codec/junk rules; assess the actual
          // persisted URL without ever clearing an existing noindex decision.
          const verdict = evaluateJunkStation(doc);
          if (verdict.isJunk) Object.assign(doc, automaticNoIndexPatch(doc, verdict));
        }
        saved.push(await this.persist(client,doc,true));
      }
      await client.query("COMMIT");
      return saved;
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  async update(filter: CatalogFilter, update: CatalogDocument, options: { many?: boolean; respectManualFields?: boolean; protectLocalCounters?: boolean; fillMissingFaviconOnly?: boolean; returnDocument?: boolean; syncRunId?: string } = {}): Promise<{ matchedCount: number; modifiedCount: number; document?: CatalogDocument }> {
    if (Object.keys(update).some((key) => key.startsWith("$") && !["$set","$unset","$inc"].includes(key))) throw new Error("Unsupported catalog mutation operator");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await fenceProviderWrite(client, options.syncRunId);
      const bulk = options.many && !options.returnDocument && !options.respectManualFields &&
        !options.protectLocalCounters && !options.fillMissingFaviconOnly ? nativeBulkMutations(update) : null;
      if (bulk) {
        const result=await this.updateNativeBulk(client,filter,bulk);
        await client.query('COMMIT');
        return result;
      }
      const { sql,values } = compileCatalogFilter(filter);
      const rows = await client.query(`SELECT s.* FROM stations s WHERE ${sql} ORDER BY s.id ${options.many ? "" : "LIMIT 1"} FOR UPDATE`, values);
      let document: CatalogDocument | undefined;
      let modifiedCount = 0;
      for (const row of rows.rows) {
        const current = catalogShape(row);
        const patch = update.$set || update;
        const next = structuredClone(current);
        const preserveHealth = (options.respectManualFields || options.syncRunId) &&
          !providerHealthIsNewer(current,patch);
        const setPath = (field: string, value: any, remove = false) => {
          const parts = pathParts(field);
          if (["_id","createdAt"].includes(parts[0])) throw new Error(`Immutable catalog field: ${field}`);
          if (options.respectManualFields && current.manualEditFields?.[parts[0]]) return;
          if (options.respectManualFields && parts[0] === 'descriptions') {
            const flags = current.manualEditFields;
            if (!flags || typeof flags !== 'object' || Array.isArray(flags) ||
              (Object.hasOwn(flags, 'descriptions') && flags.descriptions !== false)) return;
            if (parts.length > 1) {
              if (descriptionLocaleProtected(flags, parts[1])) return;
            } else {
              // Root replacement may omit a locked locale or introduce one whose absence was locked.
              const locked = new Set(Object.keys(flags).filter(key => key.startsWith('descriptions.'))
                .map(key => key.split('.')[1]).filter(locale => descriptionLocaleProtected(flags, locale)));
              if (locked.size) {
                if (!remove && (!value || typeof value !== 'object' || Array.isArray(value))) return;
                const previous = current.descriptions;
                if (!previous || typeof previous !== 'object' || Array.isArray(previous)) return;
                next.descriptions = Object.fromEntries([
                  ...Object.entries(remove ? {} : value).filter(([locale]) => !locked.has(locale)),
                  ...Object.entries(previous).filter(([locale]) => locked.has(locale)),
                ]);
                return;
              }
            }
          }
          if (options.respectManualFields && parts[0] === 'urlResolved' && current.manualEditFields?.url) return;
          if (preserveHealth && PROVIDER_HEALTH_FIELDS.has(parts[0])) return;
          if (options.fillMissingFaviconOnly && parts[0] === 'favicon' && (
            current.hasLogo === true || current.faviconLocal ||
            (current.logoAssets && Object.keys(current.logoAssets).length > 0) ||
            (typeof current.favicon === 'string' && current.favicon.trim().length > 0)
          )) return;
          if (options.protectLocalCounters && ["votes","clickCount","averageRating","totalRatings"].includes(parts[0])) {
            if (["votes","clickCount"].includes(parts[0])) next[parts[0] === "votes" ? "providerVotes" : "providerClickCount"] = value;
            return;
          }
          let cursor = next;
          for (const part of parts.slice(0,-1)) { if (!cursor[part] || typeof cursor[part] !== "object") cursor[part] = {}; cursor = cursor[part]; }
          if (remove) delete cursor[parts.at(-1)!]; else cursor[parts.at(-1)!] = value;
        };
        for (const [field,value] of Object.entries(patch)) if (!field.startsWith("$")) setPath(field,value);
        if (next.url !== current.url && !Object.hasOwn(patch,'urlResolved')) next.urlResolved = '';
        const urlsChanged = next.url !== current.url || next.urlResolved !== current.urlResolved;
        const freshProviderSuccess = (options.respectManualFields || options.syncRunId) && !preserveHealth && patch.lastCheckOk === true;
        const manuallyHidden = (current.manualEditFields?.isListVisible && current.isListVisible === false) ||
          (current.manualEditFields?.lastCheckOk && current.lastCheckOk === false);
        if ((urlsChanged || freshProviderSuccess) && !manuallyHidden && next.stationPageMode !== 'information') {
          next.isListVisible = true; next.visibilityExpiresAt = null;
          if (urlsChanged) { next.availabilityOutcome = 'inconclusive'; next.availabilityCheckedAt = null; }
        }
        for (const field of Object.keys(update.$unset || {})) setPath(field,undefined,true);
        for (const [field,value] of Object.entries(update.$inc || {})) {
          const existing = pathParts(field).reduce((value,key) => value?.[key],next);
          if (!Number.isFinite(Number(value))) throw new Error("Invalid catalog increment");
          setPath(field,Number(existing || 0)+Number(value));
        }
        if (isDeepStrictEqual(current,next)) {
          if (options.returnDocument) document=current;
          continue;
        }
        const saved = await this.persist(client,next,false,current);
        if (urlsChanged || (!preserveHealth && patch.lastCheckOk === false)) {
          await client.query(`UPDATE station_stream_health SET next_check_at=least(next_check_at,now()),
            failure_count=CASE WHEN $2 THEN 0 ELSE failure_count END,
            first_failure_at=CASE WHEN $2 THEN NULL ELSE first_failure_at END
            WHERE station_id=$1`, [current._id,urlsChanged]);
        }
        modifiedCount++;
        if (options.returnDocument) document = saved;
      }
      await client.query("COMMIT");
      return { matchedCount: rows.rowCount || 0, modifiedCount, ...(options.returnDocument ? { document } : {}) };
    } catch (error) { await client.query("ROLLBACK"); throw error; } finally { client.release(); }
  }
  private async updateNativeBulk(client:pg.PoolClient,filter:CatalogFilter,mutations:BulkMutation[]):Promise<{matchedCount:number;modifiedCount:number}> {
    const {sql,values}=compileCatalogFilter(filter);
    const bind=(value:any)=>{values.push(value);return `$${values.length}`;};
    const selected=new Set(['s.id','s.source']);
    const assignments:string[]=[],changed:string[]=[],removed:string[]=[];
    const sourcePatch:CatalogDocument={};
    for(const mutation of mutations) {
      const mapping=fields[mutation.field];
      if(mapping)selected.add(`s.${mapping[0]}`);
      const key=!mapping || mutation.remove ? bind(mutation.field) : '';
      if(mutation.remove) {
        removed.push(mutation.field);
        changed.push(`m.source ? ${key}::text`);
        if(mapping){assignments.push(`${mapping[0]}=NULL`);changed.push(`m.${mapping[0]} IS NOT NULL`);}
      } else {
        sourcePatch[mutation.field]=mutation.value;
        if(mapping) {
          const value=bind(mutation.value);
          assignments.push(`${mapping[0]}=${value}::${mapping[1]}`);
          changed.push(`m.${mapping[0]} IS DISTINCT FROM ${value}::${mapping[1]}`);
        } else changed.push(`m.source->${key}::text IS DISTINCT FROM ${bind(JSON.stringify(mutation.value))}::jsonb`);
      }
    }
    sourcePatch.updatedAt=new Date().toISOString();
    assignments.push(`source=(m.source-${bind(removed)}::text[])||${bind(JSON.stringify(sourcePatch))}::jsonb`,'updated_at=now()');
    // Materialize only matching IDs/source/changed columns inside PostgreSQL.
    // Ordered row locks preserve CAS rechecks and atomic rollback, while the
    // application receives two counts instead of every station's descriptions.
    const result=await client.query(`WITH matched AS MATERIALIZED (
      SELECT ${[...selected].join(',')} FROM stations s WHERE ${sql} ORDER BY s.id FOR UPDATE
    ), changed AS (
      UPDATE stations s SET ${assignments.join(',')} FROM matched m
      WHERE s.id=m.id AND (${changed.join(' OR ')}) RETURNING s.id
    ) SELECT (SELECT count(*)::int FROM matched) AS matched,(SELECT count(*)::int FROM changed) AS modified`,values);
    return {matchedCount:result.rows[0].matched,modifiedCount:result.rows[0].modified};
  }
  async updateProviderBatch(updates: Array<{ uuid: string; patch: CatalogDocument }>, syncRunId?: string): Promise<{ modifiedCount: number }> {
    let count = 0;
    for (const entry of updates) count += (await this.update({ stationuuid: entry.uuid }, { $set: entry.patch }, { respectManualFields: true, protectLocalCounters: true, fillMissingFaviconOnly: true, syncRunId })).modifiedCount;
    return { modifiedCount: count };
  }
  // Manual content changes must not rewrite the captured source document.
  // Lock one station, validate the entire batch, then touch only named JSON paths.
  async patchDescriptions(id: string, slug: string, changes: StationDescriptionChange[]): Promise<
    { status: 'missing' } | { status: 'conflict' } | { status: 'updated'; station: CatalogDocument }
  > {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout='5s'");
      await client.query("SET LOCAL statement_timeout='15s'");
      const row = (await client.query('SELECT * FROM stations WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!row) { await client.query('ROLLBACK'); return { status: 'missing' }; }
      const descriptions = row.descriptions || {};
      const conflict = row.slug !== slug || Array.isArray(descriptions) || typeof descriptions !== 'object' || changes.some(change => {
        const exists = Object.hasOwn(descriptions, change.locale);
        return (change.expectedLocaleObject === null ? exists : !isDeepStrictEqual(descriptions[change.locale], change.expectedLocaleObject)) ||
          (descriptions[change.locale]?.[change.field] ?? null) !== change.expectedCurrentValue;
      });
      if (conflict) { await client.query('ROLLBACK'); return { status: 'conflict' }; }
      const values: unknown[] = [id];
      const bind = (value: unknown) => { values.push(value); return `$${values.length}`; };
      let expression = "COALESCE(descriptions,'{}'::jsonb)";
      const added = new Set<string>();
      for (const change of changes) {
        if (!Object.hasOwn(descriptions, change.locale) && !added.has(change.locale)) {
          expression = `jsonb_set(${expression},${bind([change.locale])}::text[],'{}'::jsonb,true)`;
          added.add(change.locale);
        }
        expression = `jsonb_set(${expression},${bind([change.locale, change.field])}::text[],${bind(JSON.stringify(change.value))}::jsonb,true)`;
      }
      const saved = await client.query(`UPDATE stations SET descriptions=${expression},
        manual_edit_fields=COALESCE(manual_edit_fields,'{}'::jsonb)||'{"descriptions":true}'::jsonb,
        updated_at=now() WHERE id=$1 RETURNING *`, values);
      await client.query('COMMIT');
      return { status: 'updated', station: catalogShape(saved.rows[0]) };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  async patchById(id: string, patch: CatalogDocument): Promise<CatalogDocument | null> {
    return (await this.update({ _id: id },patch,{ returnDocument: true })).document || null;
  }
  async recoverStreamHealth(id: string, expected: object, evidence: { checkedAt: string; contentType: string; bytesRead: number }): Promise<
    { status: 'missing' } | { status: 'conflict' } | { status: 'rejected' } | { status: 'updated'; station: CatalogDocument }
  > {
    const checkedAt = Date.parse(evidence.checkedAt);
    if (!/^[a-f0-9]{24}$/i.test(id) || !Number.isFinite(checkedAt) || checkedAt > Date.now() + 5000 ||
        Date.now() - checkedAt > 5 * 60 * 1000 || typeof evidence.contentType !== 'string' ||
        !/^(audio\/[a-z0-9.+-]+|application\/(?:ogg|mp4|octet-stream)|video\/(?:mp2t|mp4))$/.test(evidence.contentType) || evidence.contentType.length > 256 ||
        !Number.isInteger(evidence.bytesRead) || evidence.bytesRead < 1024 || evidence.bytesRead > 65536) return { status: 'rejected' };
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SET LOCAL lock_timeout='5s'");
      await client.query("SET LOCAL statement_timeout='15s'");
      const row = (await client.query('SELECT * FROM stations WHERE id=$1 FOR UPDATE', [id])).rows[0];
      if (!row) { await client.query('ROLLBACK'); return { status: 'missing' }; }
      const station = catalogShape(row);
      if (!isDeepStrictEqual(getStreamRecoverySnapshot(station), expected)) {
        await client.query('ROLLBACK'); return { status: 'conflict' };
      }
      try { assertRecoverableStation(station); }
      catch { await client.query('ROLLBACK'); return { status: 'rejected' }; }
      const sourcePatch = {
        healthRecovery: { actor: 'admin-reviewed', checkedAt: evidence.checkedAt, previousSnapshot: expected,
          contentType: evidence.contentType, bytesRead: evidence.bytesRead },
      };
      const saved = await client.query(`UPDATE stations SET no_index=false,
        is_list_visible=true,visibility_expires_at=NULL,availability_outcome='healthy',availability_checked_at=$2::timestamptz,
        updated_at=now(),source=COALESCE(source,'{}'::jsonb)||$3::jsonb WHERE id=$1 RETURNING *`,
        [id, evidence.checkedAt, JSON.stringify(sourcePatch)]);
      await client.query(`UPDATE station_stream_health SET failure_count=0,first_failure_at=NULL,
        lease_token=NULL,lease_until=NULL,next_check_at=$2::timestamptz+interval '23 hours 50 minutes' WHERE station_id=$1`,
      [id,evidence.checkedAt]);
      await client.query('COMMIT');
      return { status: 'updated', station: catalogShape(saved.rows[0]) };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  async redirectDuplicates(primaryId: string, canonicalSlug: string, losers: Array<{ id:string; slug:string }>): Promise<number> {
    const client=await this.pool.connect();
    try {
      await client.query('BEGIN');
      const rows=await client.query('SELECT * FROM stations WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE',[[primaryId,...losers.map(row=>row.id)]]);
      const docs=rows.rows.map(catalogShape),primary=docs.find(row=>row._id===primaryId);
      if (!primary || primary.slug!==canonicalSlug) throw new Error('Canonical station changed; detect duplicates again');
      const expected=new Map(losers.map(row=>[row.id,row.slug]));
      const selected=docs.filter(row=>row._id!==primaryId);
      if(selected.some(row=>row.slug!==expected.get(row._id))) throw new Error('Duplicate slug changed; detect duplicates again');
      const aliases=[...new Set([...(primary.slugAliases || []),...selected.map(row=>row.slug)].filter(slug=>typeof slug==='string' && slug && slug!==canonicalSlug))];
      if(!isDeepStrictEqual(primary.slugAliases,aliases)) await this.persist(client,{...primary,slugAliases:aliases},false,primary);
      let redirected=0;
      for(const doc of selected) {
        if(doc.redirectToSlug===canonicalSlug && doc.noIndex===true) continue;
        await this.persist(client,{...doc,redirectToSlug:canonicalSlug,noIndex:true},false,doc);redirected++;
      }
      await client.query('COMMIT');return redirected;
    } catch(error) { await client.query('ROLLBACK');throw error; } finally { client.release(); }
  }
  /** Administrative replacement preserves IDs and their relational dependants. */
  async importSnapshot(inputs: CatalogDocument[], replace = false): Promise<{ imported: number; removed: number }> {
    const normalized = inputs.map(normalizeCatalogImport);
    const seen = new Set<string>();
    for (const doc of normalized) {
      if (seen.has(doc.stationuuid)) throw new Error(`Duplicate station UUID in import: ${doc.stationuuid}`);
      seen.add(doc.stationuuid);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // An admin snapshot must not race a provider write or another snapshot.
      await client.query('LOCK TABLE stations IN EXCLUSIVE MODE');
      const keep: string[] = [];
      for (const input of normalized) {
        const result = await client.query('SELECT * FROM stations WHERE station_uuid=$1', [input.stationuuid]);
        const current = result.rows[0] ? catalogShape(result.rows[0]) : undefined;
        const doc = { ...current,...input,_id: current?._id || input._id || crypto.randomBytes(12).toString('hex') };
        await this.persist(client,doc,!current,current);
        keep.push(doc._id);
      }
      const removed = replace ? (await client.query('DELETE FROM stations WHERE NOT(id=ANY($1::text[]))',[keep])).rowCount || 0 : 0;
      await client.query('COMMIT');
      return { imported: normalized.length,removed };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  /** Blacklist and delete are atomic: a failed audit write never deletes data. */
  async remove(filter: CatalogFilter, audit?: { reason: string; deletedBy?: string }): Promise<{ deletedCount: number; documents: CatalogDocument[] }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { sql,values } = compileCatalogFilter(filter);
      const rows = await client.query(`SELECT s.* FROM stations s WHERE ${sql} ORDER BY id FOR UPDATE`,values);
      const documents = rows.rows.map(catalogShape);
      if (audit) for (const doc of documents) await blacklistInTransaction(client, { ...doc,stationUuid: doc.stationuuid,...audit });
      const deleted = await client.query('DELETE FROM stations WHERE id=ANY($1::text[])',[documents.map(doc=>doc._id)]);
      await client.query('COMMIT');
      return { deletedCount: deleted.rowCount || 0,documents };
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  async restoreBlacklisted(id: string, fresh?: CatalogDocument): Promise<CatalogDocument | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE stations IN EXCLUSIVE MODE');
      const result = await client.query('SELECT * FROM station_blacklist WHERE id=$1 FOR UPDATE',[id]);
      if (!result.rowCount) { await client.query('ROLLBACK'); return null; }
      const bl = result.rows[0];
      if ((await client.query('SELECT 1 FROM stations WHERE station_uuid=$1 OR url=$2 LIMIT 1',[bl.station_uuid,bl.url])).rowCount) throw new Error('Station already exists in database');
      const restoredInput = { ...bl.source,...fresh,stationuuid: bl.station_uuid || fresh?.stationuuid || crypto.randomUUID(),name: fresh?.name || bl.name,url: fresh?.url || bl.url };
      // Fresh provider aliases take priority over the canonical cached snapshot.
      for (const [alias,key] of Object.entries(providerAliases)) if (fresh?.[alias] !== undefined && fresh?.[key] === undefined) delete restoredInput[key];
      const doc = normalizeCatalogImport(restoredInput);
      const restored = await this.persist(client,{ ...doc,_id: crypto.randomBytes(12).toString('hex') },true);
      await client.query('DELETE FROM station_blacklist WHERE id=$1',[id]);
      await client.query('COMMIT');
      return restored;
    } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
  }
  /** Recompute totals under row locks; concurrent merges cannot double-count. */
  async mergeDuplicates(ids: string[], options: { primaryId?:string; validateGroup?:boolean; patch?:CatalogDocument; requireSafeIdentity?:boolean; client?:pg.PoolClient; manualReview?:ManualStationMergeReview } = {}): Promise<{ deletedCount: number; primary: CatalogDocument | null; duplicates: CatalogDocument[] }> {
    const manualSelection = options.manualReview ? parseManualStationMerge({ primaryStationId: options.primaryId,
      duplicateStationIds: ids.filter(id => id !== options.primaryId), mergeData: options.patch,
      ...options.manualReview, confirm: true }, true) : undefined;
    if (manualSelection && (ids.length !== manualSelection.duplicateStationIds.length + 1 || !ids.includes(manualSelection.primaryStationId))) {
      throw new ManualStationMergeError('Manual merge selection does not match the locked IDs', 400, 'INVALID_MANUAL_MERGE');
    }
    const client = options.client || await this.pool.connect();
    const ownsTransaction = !options.client;
    const savepoint = ownsTransaction ? null : `station_merge_${crypto.randomBytes(6).toString('hex')}`;
    try {
      if (ownsTransaction) await client.query('BEGIN');
      else await client.query(`SAVEPOINT ${savepoint}`);
      if (ownsTransaction && manualSelection) {
        await client.query("SET LOCAL statement_timeout='2s'");
        await client.query("SET LOCAL lock_timeout='200ms'");
      }
      const rows = await client.query('SELECT * FROM stations WHERE id=ANY($1::text[]) ORDER BY id FOR UPDATE',[ids]);
      const docs = rows.rows.map(catalogShape).sort(options.requireSafeIdentity ? compareDuplicateSurvivors
        : (a,b)=>(b.votes || 0)-(a.votes || 0) || a._id.localeCompare(b._id));
      if (manualSelection) validateManualStationMergeReview(manualSelection, docs, manualSelection.review!);
      if (options.requireSafeIdentity) {
        const assessment = docs.length === new Set(ids).size ? assessDuplicateMerge(docs) : { eligible: false, reason: 'Detected station group changed or a member is missing' };
        if (!assessment.eligible) throw Object.assign(new Error(assessment.reason), { code: 'UNSAFE_DUPLICATE_GROUP' });
      }
      let primary = options.primaryId ? docs.find(doc=>doc._id===options.primaryId) : docs[0];
      if (options.primaryId && !primary) throw Object.assign(new Error('Primary station not found'),{ code:'PRIMARY_NOT_FOUND' });
      if (docs.length < 2) {
        await client.query(ownsTransaction ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`);
        return { deletedCount: 0,primary: primary || null,duplicates: [] };
      }
      // Revalidate the detected group: an admin may have edited it since scanning.
      if (!options.requireSafeIdentity && options.validateGroup !== false && docs.some(doc=>doc.name.trim().toLowerCase()!==primary!.name.trim().toLowerCase() || (doc.country || '')!==(primary!.country || ''))) throw new Error('Duplicate group changed; detect duplicates again');
      if (!primary) throw new Error('Primary station not found');
      const before = primary;
      const duplicates = docs.filter(doc=>doc._id!==before._id), loserIds = duplicates.map(doc=>doc._id);
      primary = preserveMergedStationMetadata(primary, duplicates);
      for (const field of ['name','url','homepage','favicon','country','language','genre']) {
        const value = (manualSelection?.changes || options.patch)?.[field];
        if (typeof value==='string' && value.trim()) { primary[field] = value.trim();primary.manualEditFields = { ...primary.manualEditFields,[field]:true }; }
      }
      if (primary.url !== before.url) {
        // An explicit manual merge URL is a new endpoint, not verified evidence.
        primary.urlResolved = ''; primary.availabilityOutcome = 'inconclusive'; primary.availabilityCheckedAt = null;
        primary.mergedUrls = [...new Set([...primary.mergedUrls, primary.url])];
        if (!before.manualEditFields?.isListVisible && !(before.manualEditFields?.lastCheckOk && before.lastCheckOk === false)) { primary.isListVisible = true; primary.visibilityExpiresAt = null; }
        await client.query(`UPDATE station_stream_health SET failure_count=0,first_failure_at=NULL,lease_token=NULL,lease_until=NULL,next_check_at=now() WHERE station_id=$1`, [primary._id]);
      }
      const changeTimes = docs.map(doc=>new Date(doc.lastChangeTime).getTime()).filter(Number.isFinite);
      if (changeTimes.length) primary.lastChangeTime = new Date(Math.min(...changeTimes));
      const ratings = await client.query('SELECT * FROM station_ratings WHERE station_id=ANY($1::text[]) ORDER BY updated_at DESC,id FOR UPDATE',[loserIds]);
      for (const doc of duplicates) await blacklistInTransaction(client,{ ...doc,stationUuid: doc.stationuuid,
        reason: 'Duplicate merge: preserved original station',deletedBy: 'admin',
        mergeAudit: { survivorId: primary._id, mergedAt: new Date().toISOString(), ratings: ratings.rows.filter(rating=>rating.station_id===doc._id) } }, true);

      const aliases = [...new Set<string>([...primary.mergedStationIds, ...primary.mergedStationUuids])];
      const aliasConflict = await client.query('SELECT 1 FROM stations WHERE (id=ANY($1::text[]) OR station_uuid=ANY($1::text[])) AND NOT(id=ANY($2::text[])) LIMIT 1', [aliases, ids]);
      if (aliasConflict.rowCount) throw Object.assign(new Error('Station merge aliases conflict with another live station'), { code: 'MERGE_ALIAS_CONFLICT' });
      await client.query('UPDATE station_merge_aliases SET station_id=$1 WHERE station_id=ANY($2::text[])', [primary._id, loserIds]);
      const savedAliases = await client.query(`INSERT INTO station_merge_aliases(alias,station_id)
        SELECT alias,$1 FROM unnest($2::text[]) AS alias ON CONFLICT(alias) DO UPDATE SET station_id=excluded.station_id
        WHERE station_merge_aliases.station_id=ANY($3::text[]) RETURNING alias`, [primary._id, aliases, ids]);
      if (savedAliases.rowCount !== aliases.length) throw Object.assign(new Error('Station merge alias ownership changed'), { code: 'MERGE_ALIAS_CONFLICT' });
      await client.query(`INSERT INTO user_favorites(user_id,station_id,created_at)
        SELECT user_id,$1,min(created_at) FROM user_favorites WHERE station_id=ANY($2::text[]) GROUP BY user_id
        ON CONFLICT(user_id,station_id) DO UPDATE SET created_at=least(user_favorites.created_at,excluded.created_at)`,[primary._id,loserIds]);
      // Preserve one-vote identities through station merges, including old aliases.
      await client.query(`INSERT INTO station_votes(station_id,user_id,created_at)
        SELECT $1,user_id,min(created_at) FROM station_votes WHERE station_id=ANY($2::text[])
        GROUP BY user_id ON CONFLICT (station_id,user_id) DO NOTHING`, [primary._id,loserIds]);
      // Preserve ratings unless that principal already rated the survivor.
      for (const rating of ratings.rows) {
        const conflict = await client.query('SELECT 1 FROM station_ratings WHERE station_id=$1 AND (($2::text IS NOT NULL AND user_id=$2) OR ($3::text IS NOT NULL AND session_id=$3)) LIMIT 1',[primary._id,rating.user_id,rating.session_id]);
        if (!conflict.rowCount) await client.query('UPDATE station_ratings SET station_id=$1 WHERE id=$2',[primary._id,rating.id]);
      }
      await client.query('UPDATE listening_history SET station_id=$1,station_name=$3 WHERE station_id=ANY($2::text[])',[primary._id,loserIds,primary.name]);
      for (const table of ['recommendation_events', 'listening_sessions']) {
        await client.query(`UPDATE ${table} SET station_id=$1,station_name=$3 WHERE station_id=ANY($2::text[])`, [primary._id, loserIds, primary.name]);
      }
      await client.query('UPDATE analytics_events SET station_id=$1 WHERE station_id=ANY($2::text[])', [primary._id, loserIds]);
      // Similarity scores are derived cache data, not user history. Old pairs
      // would collide or become self-pairs after renaming, so regenerate them.
      await client.query('DELETE FROM station_similarities WHERE station_id_1=ANY($1::text[]) OR station_id_2=ANY($1::text[])', [loserIds]);
      await client.query(`UPDATE users u SET source=jsonb_set(u.source,'{recentlyPlayedStations}',
        (SELECT COALESCE(jsonb_agg(entry ORDER BY ord),'[]'::jsonb) FROM (
          SELECT DISTINCT ON (station_id) entry,ord FROM (
            SELECT ord,CASE WHEN COALESCE(item->>'stationId',item#>>'{}')=ANY($2::text[]) THEN $1 ELSE COALESCE(item->>'stationId',item#>>'{}') END AS station_id,
              CASE WHEN COALESCE(item->>'stationId',item#>>'{}')=ANY($2::text[])
                THEN CASE WHEN jsonb_typeof(item)='object' THEN item||jsonb_build_object('stationId',$1::text) ELSE to_jsonb($1::text) END ELSE item END AS entry
            FROM jsonb_array_elements(CASE WHEN jsonb_typeof(u.source->'recentlyPlayedStations')='array' THEN u.source->'recentlyPlayedStations' ELSE '[]'::jsonb END) WITH ORDINALITY AS recent(item,ord)
          ) mapped ORDER BY station_id,ord
        ) deduplicated),true)
        WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(u.source->'recentlyPlayedStations')='array' THEN u.source->'recentlyPlayedStations' ELSE '[]'::jsonb END) item
          WHERE COALESCE(item->>'stationId',item#>>'{}')=ANY($2::text[]))`, [primary._id, loserIds]);
      for (const [table, column] of [['cast_sessions', 'current_station'], ['cast_commands', 'station']]) {
        await client.query(`UPDATE ${table} SET ${column}=${column}
          || CASE WHEN ${column} ? 'stationId' THEN jsonb_build_object('stationId',$1::text) ELSE '{}'::jsonb END
          || CASE WHEN ${column} ? '_id' THEN jsonb_build_object('_id',$1::text) ELSE '{}'::jsonb END
          || CASE WHEN ${column} ? 'id' THEN jsonb_build_object('id',$1::text) ELSE '{}'::jsonb END
          WHERE ${column}->>'stationId'=ANY($2::text[]) OR ${column}->>'_id'=ANY($2::text[]) OR ${column}->>'id'=ANY($2::text[])`, [primary._id, loserIds]);
      }
      primary.votes = docs.reduce((sum,doc)=>sum+(doc.votes || 0),0);
      primary.clickCount = docs.reduce((sum,doc)=>sum+(doc.clickCount || 0),0);
      const ratingsSummary = (await client.query('SELECT count(*)::integer AS total,COALESCE(avg(rating),0)::real AS average FROM station_ratings WHERE station_id=$1',[primary._id])).rows[0];
      primary.totalRatings = ratingsSummary.total; primary.averageRating = ratingsSummary.average;
      const saved = await this.persist(client,primary,false,before);
      const deleted = await client.query('DELETE FROM stations WHERE id=ANY($1::text[])',[loserIds]);
      await client.query(ownsTransaction ? 'COMMIT' : `RELEASE SAVEPOINT ${savepoint}`);
      return { deletedCount: deleted.rowCount || 0,primary: saved,duplicates };
    } catch (error) {
      if (ownsTransaction) await client.query('ROLLBACK');
      else { await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`); await client.query(`RELEASE SAVEPOINT ${savepoint}`); }
      throw error;
    } finally { if (ownsTransaction) client.release(); }
  }
  private async persist(client: pg.PoolClient, input: CatalogDocument, insert: boolean, previous?:CatalogDocument): Promise<CatalogDocument> {
    const now = new Date();
    const doc: CatalogDocument = { slugAliases: [],hls: false,votes: 0,clickCount: 0,clickTrend: 0,averageRating: 0,totalRatings: 0,
      lastCheckOk: true,isListVisible: true,hasLogo: false,descriptions: {},manualEditFields: {},isFeatured: false,
      showInGlobalPopular: false,noIndex: false,createdAt: now,...input,updatedAt: now };
    const informationWithoutStream = doc.stationPageMode === 'information' && doc.url === '';
    if (!doc.stationuuid || !doc.name || (!doc.url && !informationWithoutStream)) throw new Error("Station UUID, name and URL are required");
    if (Array.isArray(doc.tags)) doc.tags = doc.tags.join(",");
    const entries = Object.entries(fields);
    const values = entries.map(([field,[,type]]) => type === "jsonb" ? (doc[field] == null ? null : JSON.stringify(doc[field])) : doc[field] ?? null);
    values.push(JSON.stringify(doc));
    const columns = [...entries.map(([, [column]]) => column),"source"];
    const query = insert
      ? `INSERT INTO stations(${columns.join(",")}) VALUES (${values.map((_,i) => `$${i+1}`).join(",")}) RETURNING *`
      : `UPDATE stations SET ${columns.slice(1).map((column,i) => `${column}=$${i+2}`).join(",")} WHERE id=$1 RETURNING *`;
    const result = await client.query(query,values);
    if (insert || !previous || String(previous.tags || '')!==String(doc.tags || '')) {
      const tagList = String(doc.tags || "").split(",");
      const genres = [...new Set(tagList.map((value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"").slice(0,160)).filter(Boolean))];
      await client.query("DELETE FROM station_genres WHERE station_id=$1", [doc._id]);
      if(genres.length)await client.query("INSERT INTO station_genres(station_id,genre_slug,position) SELECT $1,slug,(position-1)::integer FROM unnest($2::text[]) WITH ORDINALITY AS tags(slug,position)",[doc._id,genres]);
    }
    return catalogShape(result.rows[0]);
  }
}

let catalog: PostgresCatalogStore | undefined;
export const pgCatalog = () => catalog ||= new PostgresCatalogStore();

export function normalizeCatalogImport(input: CatalogDocument): CatalogDocument {
  const doc = { ...input };
  for (const [alias,key] of Object.entries(providerAliases)) if (doc[key] === undefined && doc[alias] !== undefined) doc[key] = doc[alias];
  for (const key of ['name','url','stationuuid']) if (typeof doc[key] !== 'string' || !doc[key].trim()) throw new Error(`Station ${key} is required`); else doc[key] = doc[key].trim();
  for (const key of ['hls','lastCheckOk']) if (typeof doc[key] === 'number') doc[key] = doc[key] === 1;
  if (Array.isArray(doc.languageCodes)) doc.languageCodes = doc.languageCodes.join(',');
  if (doc.lastCheckTime === '') doc.lastCheckTime = null;
  if (doc.hasLogo === undefined) doc.hasLogo = Boolean(doc.logoAssets?.webp256 || doc.logoAssets?.webp96 || doc.favicon);
  return doc;
}
async function blacklistInTransaction(client: pg.PoolClient, doc: CatalogDocument, preserveSnapshot = false): Promise<CatalogDocument> {
  for (const key of [`blacklist:url:${doc.url}`, ...(doc.stationUuid ? [`blacklist:uuid:${doc.stationUuid}`] : [])].sort()) await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
  const existing = await client.query(`SELECT * FROM station_blacklist WHERE (url=$1 OR ($2::text IS NOT NULL AND station_uuid=$2))
    AND NULLIF(source#>>'{mergeAudit,survivorId}','') IS NULL ORDER BY id LIMIT 1`,[doc.url,doc.stationUuid || null]);
  if (!preserveSnapshot && existing.rows[0]) return blacklistShape(existing.rows[0]);
  const snapshot = { ...doc };
  // A restored old merge archive can later be explicitly removed by an admin.
  // Do not accidentally carry its old UUID-only scope into the new manual ban.
  if (!preserveSnapshot) delete snapshot.mergeAudit;
  const row = (await client.query(`INSERT INTO station_blacklist(id,station_uuid,url,name,reason,deleted_by,source)
    VALUES($1,$2,$3,$4,$5,$6,$7::jsonb) RETURNING *`,[crypto.randomBytes(12).toString('hex'),doc.stationUuid || null,doc.url,doc.name,doc.reason || null,doc.deletedBy || 'admin',JSON.stringify(snapshot)])).rows[0];
  return blacklistShape(row);
}
function blacklistShape(row: CatalogDocument): CatalogDocument {
  return { ...row.source,_id: row.id,stationUuid: row.station_uuid,url: row.url,name: row.name,reason: row.reason,deletedBy: row.deleted_by,deletedAt: row.deleted_at,createdAt: row.created_at };
}
export async function pgBlacklistAdd(doc: CatalogDocument, options: { adminReban?: boolean } = {}): Promise<CatalogDocument> {
  const client = await getPostgresPool().connect();
  try {
    await client.query('BEGIN');
    if (options.adminReban) {
      // Match and lock the current identity before blacklist locks, as removal
      // does. A historical shared URL alone must not revoke another station.
      const current = await client.query(`SELECT id FROM stations
        WHERE ($2::text IS NOT NULL AND station_uuid=$2) OR ($2::text IS NULL AND url=$1)
        ORDER BY id FOR SHARE`, [doc.url, doc.stationUuid || null]);
      for (const key of [`blacklist:url:${doc.url}`, ...(doc.stationUuid ? [`blacklist:uuid:${doc.stationUuid}`] : [])].sort()) {
        await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [key]);
      }
      const existing = await client.query(`SELECT b.* FROM station_blacklist b
        WHERE (b.url=$1 OR ($2::text IS NOT NULL AND b.station_uuid=$2))
          AND NULLIF(b.source#>>'{mergeAudit,survivorId}','') IS NULL
        ORDER BY b.id FOR UPDATE`, [doc.url, doc.stationUuid || null]);
      if (existing.rows.length) {
        const eligible = await client.query(`SELECT b.id FROM station_blacklist b JOIN stations restored
          ON restored.id=b.source#>>'{verifiedRestoration,stationId}' AND restored.station_uuid=b.station_uuid
          WHERE b.id=ANY($1::text[]) AND restored.id=$2
            AND b.reason='User explicitly approved deletion of unresolved 1832 cohort on 2026-10-23'
            AND b.source#>>'{verifiedRestoration,kind}'='verified-cohort-recovery-20261109'
            AND b.source#>>'{verifiedRestoration,stationId}'=b.source->>'_id'
            AND b.source#>>'{verifiedRestoration,stationUuid}'=b.station_uuid
            AND NULLIF(b.source#>>'{verifiedRestoration,verifiedAt}','') IS NOT NULL
            AND restored.no_index=false AND restored.redirect_to_slug IS NULL AND restored.is_list_visible=true
            AND (NOT b.source ? 'verifiedRestorationRevocations'
              OR jsonb_typeof(b.source->'verifiedRestorationRevocations')='array')`,
        [existing.rows.map(row => row.id), current.rows.length === 1 ? current.rows[0].id : null]);
        if (eligible.rows.length !== existing.rows.length) {
          throw Object.assign(new Error('Station is already blacklisted'), {
            code: 'STATION_ALREADY_BLACKLISTED', blacklistedStation: blacklistShape(existing.rows[0]),
          });
        }
        // Keep the original deletion audit and the complete verification marker;
        // only its active exemption is removed, with an append-only revocation.
        await client.query(`UPDATE station_blacklist SET source=(source-'verifiedRestoration') ||
          jsonb_build_object('verifiedRestorationRevocations',
            COALESCE(source->'verifiedRestorationRevocations','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
              'marker',source->'verifiedRestoration','revokedAt',clock_timestamp(),
              'revokedBy',$2::text,'reason',$3::text)))
          WHERE id=ANY($1::text[])`,
        [eligible.rows.map(row => row.id), doc.deletedBy || 'admin', doc.reason || 'Manual blacklist']);
        // A repaired stream can differ from the historical URL. Record the new
        // explicit ban too, so both its current URL and UUID remain blocked.
        const snapshot = { ...doc };
        delete snapshot.mergeAudit;
        delete snapshot.verifiedRestoration;
        const row = await blacklistInTransaction(client, snapshot, true);
        await client.query('COMMIT');
        return row;
      }
    }
    const row = await blacklistInTransaction(client,doc);
    await client.query('COMMIT');
    return row;
  }
  catch(error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
export async function pgBlacklistGet(id: string): Promise<CatalogDocument | null> {
  const row = (await getPostgresPool().query('SELECT * FROM station_blacklist WHERE id=$1',[id])).rows[0];
  return row ? blacklistShape(row) : null;
}
export async function pgBlacklistFind(url: string, uuid?: string): Promise<CatalogDocument | null> {
  const row = (await getPostgresPool().query(`SELECT * FROM station_blacklist WHERE (url=$1 OR ($2::text IS NOT NULL AND station_uuid=$2))
    AND NULLIF(source#>>'{mergeAudit,survivorId}','') IS NULL ORDER BY id LIMIT 1`,[url,uuid || null])).rows[0];
  return row ? blacklistShape(row) : null;
}
export async function pgBlacklistPage(search: string, limit: number, offset: number): Promise<{ rows: CatalogDocument[]; total: number }> {
  const predicate = "($1='' OR position(lower($1) in lower(name))>0 OR position(lower($1) in lower(url))>0 OR position(lower($1) in lower(COALESCE(reason,'')))>0)";
  const [rows,count] = await Promise.all([getPostgresPool().query(`SELECT * FROM station_blacklist WHERE ${predicate} ORDER BY created_at DESC,id LIMIT $2 OFFSET $3`,[search,limit,offset]),getPostgresPool().query(`SELECT count(*)::integer AS total FROM station_blacklist WHERE ${predicate}`,[search])]);
  return { rows: rows.rows.map(blacklistShape),total: count.rows[0].total };
}

export async function pgCreateSyncRun(): Promise<CatalogDocument> {
  const id = crypto.randomBytes(12).toString("hex");
  const row = (await getPostgresPool().query("INSERT INTO catalog_sync_runs(id,sync_type,status) VALUES ($1,'incremental','running') RETURNING *", [id])).rows[0];
  return { _id: id, syncType: "incremental",status: row.status,startedAt: row.started_at };
}
export async function pgSaveSyncRun(run: CatalogDocument, pool: pg.Pool = getPostgresPool()): Promise<void> {
  const counters = Object.fromEntries(Object.entries(run).filter(([key]) => key.startsWith("stations")));
  const result = await pool.query(`UPDATE catalog_sync_runs
    SET status=CASE WHEN cancel_requested THEN 'stopped' ELSE $2 END,
        counters=counters||$3::jsonb,error=$4,completed_at=$5
    WHERE id=$1 AND status='running' AND (NOT cancel_requested OR $2<>'running') RETURNING status`,
    [run._id,run.status,JSON.stringify(counters),run.error || run.errorMessage || null,run.completedAt || null]);
  if (!result.rowCount) throw syncFencedError();
  run.status = result.rows[0].status;
}
export async function pgSyncLogs(limit = 10): Promise<CatalogDocument[]> {
  const result = await getPostgresPool().query("SELECT * FROM catalog_sync_runs ORDER BY started_at DESC LIMIT $1", [Math.max(1,Math.min(limit,1000))]);
  return result.rows.map((row) => ({ ...row.counters,_id: row.id,syncType: row.sync_type,status: row.status,error: row.error,errorMessage: row.error,startedAt: row.started_at,completedAt: row.completed_at }));
}
export async function pgSyncBlacklist(): Promise<CatalogDocument[]> {
  // A verified restoration may resume maintenance without erasing its deletion
  // audit. Independent bans and the catalog's new-import guard still apply.
  return (await getPostgresPool().query(`SELECT b.station_uuid AS "stationUuid",b.url,
    NULLIF(b.source#>>'{mergeAudit,survivorId}','') IS NULL AS "blocksUrl"
    FROM station_blacklist b WHERE NOT EXISTS (
      SELECT 1 FROM stations restored
      WHERE b.reason='User explicitly approved deletion of unresolved 1832 cohort on 2026-10-23'
        AND b.source#>>'{verifiedRestoration,kind}'='verified-cohort-recovery-20261109'
        AND b.source#>>'{verifiedRestoration,stationId}'=b.source->>'_id'
        AND b.source#>>'{verifiedRestoration,stationUuid}'=b.station_uuid
        AND NULLIF(b.source#>>'{verifiedRestoration,verifiedAt}','') IS NOT NULL
        AND restored.id=b.source#>>'{verifiedRestoration,stationId}'
        AND restored.station_uuid=b.station_uuid
        AND restored.no_index=false AND restored.redirect_to_slug IS NULL
        AND restored.is_list_visible=true
    )`)).rows;
}
