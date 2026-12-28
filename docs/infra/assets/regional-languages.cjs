const fs = require('node:fs/promises');
const path = require('node:path');

// One reviewed catalogue supplies the explicitly marked client UI.
module.exports = async function buildRegionalLanguages(root, check) {
  const app = path.join(root, 'component/zenith-erp-app');
  const catalog = JSON.parse(await fs.readFile(path.join(app, 'script/RegionalLanguageMessages.json'), 'utf8'));
  const codes = catalog.languages.map(item => item.code);
  if (codes.join(',') !== 'en,ta,te,ml,kn,hi' || catalog.columns.join(',') !== codes.slice(1).join(',')) throw new Error('Invalid regional language catalogue');
  for (const [original, translations] of Object.entries(catalog.messages)) {
    if (translations.length !== 5 || translations.some(value => typeof value !== 'string' || !value.trim())) throw new Error('Incomplete translation: ' + original);
  }
  const outputs = {
    'screen/zenithstatic/js/regional-language-data.js': '// Generated from RegionalLanguageMessages.json by docs/infra/assets/build.cjs.\nwindow.ZenithLanguageCatalog = ' + JSON.stringify(catalog) + ';\n'
  };
  for (const [relative, text] of Object.entries(outputs)) {
    const target = path.join(app, relative);
    if (check) {
      if (await fs.readFile(target, 'utf8').catch(() => '') !== text) throw new Error('Rebuild regional language assets: ' + relative);
    } else await fs.writeFile(target, text);
  }
};
