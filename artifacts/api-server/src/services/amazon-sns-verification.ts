import { verify, X509Certificate } from "node:crypto";

type Envelope = Record<string, unknown>;
const fields = {
  Notification: ["Message", "MessageId", "Subject", "Timestamp", "TopicArn", "Type"],
  SubscriptionConfirmation: ["Message", "MessageId", "SubscribeURL", "Timestamp", "Token", "TopicArn", "Type"],
};

export async function verifyAmazonSns(envelope: Envelope) {
  const { Type, TopicArn, SigningCertURL, SignatureVersion, Signature } = envelope;
  if ((Type !== "Notification" && Type !== "SubscriptionConfirmation") ||
      typeof Signature !== "string" || !/^[A-Za-z0-9+/]{64,1024}={0,2}$/.test(Signature) ||
      (SignatureVersion !== "1" && SignatureVersion !== "2") ||
      typeof SigningCertURL !== "string" || typeof TopicArn !== "string") return false;
  const topic = /^arn:aws:sns:([a-z0-9-]+):\d{12}:[a-zA-Z0-9_-]+(?:\.fifo)?$/.exec(TopicArn);
  if (!topic || !new RegExp(`^https://sns\\.${topic[1]}\\.amazonaws\\.com/SimpleNotificationService-[0-9a-f]{32}\\.pem$`, "i").test(SigningCertURL)) return false;
  const keys = fields[Type].filter(key => key !== "Subject" || key in envelope);
  if (keys.some(key => typeof envelope[key] !== "string")) return false;
  const time = Date.parse(String(envelope.Timestamp));
  if (!Number.isFinite(time) || time > Date.now() + 300_000 || time < Date.now() - 30 * 86400_000) return false;
  const metadata = await fetch(SigningCertURL, { redirect: "error", signal: AbortSignal.timeout(3500) });
  if (!metadata.ok) throw new Error("SNS certificate unavailable");
  const pem = await metadata.text();
  if (pem.length > 8192) return false;
  const certificate = new X509Certificate(pem);
  if (Date.parse(certificate.validFrom) > Date.now() || Date.parse(certificate.validTo) < Date.now()) return false;
  const canonical = keys.map(key => `${key}\n${envelope[key]}\n`).join("");
  return verify(SignatureVersion === "2" ? "RSA-SHA256" : "RSA-SHA1", Buffer.from(canonical), certificate.publicKey, Buffer.from(Signature, "base64"));
}
