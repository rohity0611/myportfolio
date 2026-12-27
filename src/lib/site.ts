const raw =
  process.env.NEXT_PUBLIC_SITE_URL || "https://myportfolio-mioefmmf9-rohit-612.vercel.app";

export const siteUrl = raw.replace(/\/+$/, "");
