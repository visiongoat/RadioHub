import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
const ts = (name: string) => timestamp(name, { withTimezone: true });
export const advertisements = pgTable(
  "advertisements",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    imageUrl: text("image_url").notNull(),
    altText: text("alt_text").notNull().default(""),
    seoDescription: text("seo_description").notNull().default(""),
    url: text("url").notNull(),
    position: text("position").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("advertisements_active_position").on(
      t.isActive,
      t.position,
      t.createdAt.desc(),
    ),
    check(
      "advertisements_position_check",
      sql`${t.position} IN ('desktop_sidebar','mobile_bottom','middle_section')`,
    ),
  ],
);
export const footerSocialMedia = pgTable(
  "footer_social_media",
  {
    id: text("id").primaryKey(),
    platform: text("platform").notNull(),
    url: text("url").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    position: integer("position").notNull().default(0),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("footer_social_media_active_position").on(t.isActive, t.position),
    check(
      "footer_social_media_platform_check",
      sql`${t.platform} IN ('facebook','instagram','twitter','linkedin','whatsapp','telegram','reddit','pinterest','youtube','tiktok')`,
    ),
  ],
);
export const seoMetadata = pgTable(
  "seo_metadata",
  {
    id: text("id").primaryKey(),
    pageType: text("page_type").notNull(),
    routeKey: text("route_key").notNull(),
    language: text("language").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull(),
    ogTitle: text("og_title"),
    ogDescription: text("og_description"),
    ogImageUrl: text("og_image_url"),
    twitterTitle: text("twitter_title"),
    twitterDescription: text("twitter_description"),
    twitterImageUrl: text("twitter_image_url"),
    canonicalUrl: text("canonical_url"),
    metaKeywords: text("meta_keywords"),
    noIndex: boolean("no_index").notNull().default(false),
    noFollow: boolean("no_follow").notNull().default(false),
    source: text("source").notNull().default("manual"),
    status: text("status").notNull().default("draft"),
    updatedBy: text("updated_by"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique().on(t.pageType, t.routeKey, t.language),
    index("seo_metadata_status").on(t.pageType, t.status, t.language),
    check(
      "seo_metadata_page_type_check",
      sql`${t.pageType} IN ('homepage','genre_list','genre_detail','station_detail','country_list','country_detail','region','search','static')`,
    ),
    check(
      "seo_metadata_source_check",
      sql`${t.source} IN ('manual','ai_generated','template')`,
    ),
    check(
      "seo_metadata_status_check",
      sql`${t.status} IN ('draft','published')`,
    ),
  ],
);
export const appLogs = pgTable(
  "app_logs",
  {
    id: text("id").primaryKey(),
    deviceId: text("device_id").notNull(),
    appVersion: text("app_version").notNull(),
    buildNumber: text("build_number").notNull().default(""),
    platform: text("platform").notNull(),
    logs: jsonb("logs").notNull().default([]),
    apiKeyHash: text("api_key_hash").notNull().default(""),
    isCarPlayLog: boolean("is_car_play_log").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("app_logs_created").on(t.createdAt.desc()),
    index("app_logs_owner_created").on(t.apiKeyHash, t.createdAt.desc()),
    index("app_logs_platform_created").on(t.platform, t.createdAt.desc()),
    index("app_logs_device_created").on(t.deviceId, t.createdAt.desc()),
    index("app_logs_entries").using("gin", t.logs.op("jsonb_path_ops")),
    check("app_logs_platform_check", sql`${t.platform} IN ('ios','android')`),
    check("app_logs_logs_check", sql`jsonb_typeof(${t.logs})='array'`),
  ],
);
export const feedback = pgTable(
  "feedback",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    subject: text("subject").notNull(),
    message: text("message").notNull(),
    email: text("email"),
    userId: text("user_id"),
    status: text("status").notNull().default("open"),
    response: text("response"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at"),
  },
  (t) => [
    index("feedback_status_created").on(t.status, t.createdAt.desc()),
    index("feedback_user_created").on(t.userId, t.createdAt.desc()),
    index("feedback_type_status").on(t.type, t.status),
    check("feedback_type_check", sql`${t.type} IN ('bug','feature','general')`),
    check(
      "feedback_status_check",
      sql`${t.status} IN ('open','in-progress','resolved','closed')`,
    ),
  ],
);

export const feedbackEmailReplies = pgTable(
  "feedback_email_replies",
  {
    id: text("id").primaryKey(),
    feedbackId: text("feedback_id").notNull().references(() => feedback.id, { onDelete: "cascade" }),
    recipient: text("recipient").notNull(),
    subject: text("subject").notNull(),
    body: text("body").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    sentAt: ts("sent_at"),
    providerMessageId: text("provider_message_id"),
  },
  (t) => [index("feedback_email_replies_feedback_idx").on(t.feedbackId, t.sentAt.desc()).where(sql`${t.sentAt} IS NOT NULL`)],
);

export const stationRequests = pgTable('station_requests', {
  id: text('id').primaryKey(),
  stationId: text('station_id'),
  contentUrl: text('content_url'),
  language: text('language').notNull().default('en'),
  removalRecord: jsonb('removal_record'),
  proposedChanges: jsonb('proposed_changes'),
  stationName: text('station_name').notNull(),
  homepage: text('homepage'),
  kind: text('kind').notNull(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  details: text('details').notNull(),
  emailVerifiedAt: ts('email_verified_at'),
  lastNoticeAt: ts('last_notice_at'),
  domainMatch: boolean('domain_match').notNull().default(false),
  status: text('status').notNull().default('pending'),
  history: jsonb('history').notNull().default([]),
  createdAt: ts('created_at').notNull().defaultNow(),
  updatedAt: ts('updated_at').notNull().defaultNow(),
}, t => [
  check('station_requests_kind_check', sql`${t.kind} IN ('claim','update','remove','rights')`),
  check('station_requests_changes_check', sql`${t.proposedChanges} IS NULL OR (${t.kind} = 'update' AND jsonb_typeof(${t.proposedChanges}) = 'object' AND ${t.proposedChanges} <> '{}'::jsonb)`),
  check('station_requests_language_check', sql`${t.language} IN ('tr','de','en')`),
  check('station_requests_target', sql`(${t.stationId} IS NOT NULL AND ${t.contentUrl} IS NULL) OR (${t.kind}='rights' AND ${t.stationId} IS NULL AND ${t.contentUrl} IS NOT NULL)`),
  check('station_requests_status_check', sql`${t.status} IN ('pending','review','approved','rejected','revoked')`),
  check('station_requests_check', sql`${t.kind}='rights' OR ${t.emailVerifiedAt} IS NOT NULL`),
  index('station_requests_queue').on(t.status, t.createdAt.desc()),
  index('station_requests_station').on(t.stationId, t.createdAt.desc()),
  uniqueIndex('station_requests_one_owner').on(t.stationId).where(sql`${t.kind}='claim' AND ${t.status}='approved'`),
  uniqueIndex('station_requests_open').on(t.stationId,t.email,t.kind).where(sql`${t.status} IN ('pending','review') AND ${t.kind}<>'rights'`),
]);

export const stationRequestChecks = pgTable('station_request_checks', {
  language: text('language').notNull().default('en'),
  id: text('id').primaryKey(),
  recipientHash: text('recipient_hash').notNull(),
  inputHash: text('input_hash').notNull(),
  otpHash: text('otp_hash'),
  attempts: integer('attempts').notNull().default(0),
  createdAt: ts('created_at').notNull().defaultNow(),
}, t => [
  index('station_request_checks_created').on(t.createdAt),
  index('station_request_checks_address').on(t.recipientHash,t.createdAt.desc()),
]);

export const stationRequestMail = pgTable('station_request_mail', {
  id: text('id').primaryKey(),
  requestId: text('request_id').notNull().references(() => stationRequests.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  publicReason: text('public_reason'),
  createdAt: ts('created_at').notNull().defaultNow(),
  attempts: integer('attempts').notNull().default(0),
  nextAttemptAt: ts('next_attempt_at').notNull().defaultNow(),
  acceptedAt: ts('accepted_at'),
  providerId: text('provider_id'),
}, t => [
  check('station_request_mail_event_check', sql`${t.event} IN ('receipt','approved','rejected','revoked','removed')`),
  unique('station_request_mail_request_id_event_key').on(t.requestId, t.event),
  index('station_request_mail_due').on(t.nextAttemptAt).where(sql`${t.acceptedAt} IS NULL AND ${t.attempts}<5`),
]);
