// jsdom and the html parser behind the email library ship parts as ES modules
// only. Node loads those itself, jest has to compile them. The target keeps
// class fields as written, ts-jest would move them in front of super().
// Jest doesn't notice an edit here, run it with --clearCache once.
const ts = require('typescript');

module.exports = {
  process: (source, fileName) => ({
    code: ts.transpileModule(source, {
      fileName,
      compilerOptions: {
        allowJs: true,
        esModuleInterop: true,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  }),
};
