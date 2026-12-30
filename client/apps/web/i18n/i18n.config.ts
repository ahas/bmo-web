// The engine's own settings for the console's packs (docs/web.md, 「Wording and the language pack」): a key a
// language's pack lacks reads as the Korean source's. A bundle's missing language is filled before it gets here.
export default defineI18nConfig(() => ({
  fallbackLocale: "ko",
  fallbackWarn: false
}));
