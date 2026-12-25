// Keep the production defaults offline while allowing tests to exercise dev-only branches.
Object.assign(globalThis, {
  __DEV__: false,
  __LOG_SERVER__: '',
  __POSTHOG_KEY__: '',
  __POSTHOG_HOST__: '',
  __VERSION__: 'test',
})
