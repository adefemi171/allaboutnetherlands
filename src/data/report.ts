// The separate newsletter service handles /api/newsletter/.
import { owner } from "./site";

/** The owner's address, for mailto links and as the default for reports. */
export const ownerMail = `mailto:${owner.email}`;

function endpoint(configured: string | undefined, local: string): string {
  const value = (configured ?? "").trim();
  if (/^(https:\/\/|mailto:)/i.test(value)) return value;
  return import.meta.env.DEV ? local : ownerMail;
}

export const reportEndpoint: string = endpoint(
  import.meta.env.PUBLIC_REPORT_ENDPOINT,
  "/api/report/",
);
