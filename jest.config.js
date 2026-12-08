const nextJest = require('next/jest')

const createJestConfig = nextJest({
  // Provide the path to your Next.js app to load next.config.js and .env files
  dir: './',
})

// Add any custom config to be passed to Jest
const customJestConfig = {
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  moduleNameMapper: {
    // Handle module aliases (this will be automatically configured for you based on your tsconfig.json paths)
    '^@/(.*)$': '<rootDir>/$1',
  },
  testPathIgnorePatterns: ['/node_modules/', '<rootDir>/e2e/', '<rootDir>/.kilo/'],
  modulePathIgnorePatterns: ['<rootDir>/.kilo/'],
  testEnvironment: 'jest-environment-jsdom',
}

// createJestConfig is exported this way to ensure that next/jest can load the Next.js config which is async.
// Allow ESM-only packages (such as postgres v4) to be transformed by SWC in Jest under pnpm.
const getNextJestConfig = createJestConfig(customJestConfig)

module.exports = async () => {
  const config = await getNextJestConfig()
  config.transformIgnorePatterns = (config.transformIgnorePatterns || []).map((pattern) =>
    pattern.replace(/\(geist\|/g, '(postgres|geist|')
  )
  return config
}