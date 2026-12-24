// Expo's preset (#2754). The React Compiler comes with it, turned on by
// `experiments.reactCompiler` in app.config.ts.
module.exports = function (api) {
  api.cache(true)
  return { presets: ['babel-preset-expo'] }
}
