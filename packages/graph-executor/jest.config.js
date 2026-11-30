/** @type {import('jest').Config} */
export default {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    '^@harness/shared$': '<rootDir>/../shared/dist/index.js',
    '^@harness/shared/utils$': '<rootDir>/../shared/dist/utils/index.js',
    '^@harness/shared/(.*)$': '<rootDir>/../shared/dist/$1/index.js',
    '^@harness/graph-executor$': '<rootDir>/src/index.ts',
    '^@harness/graph-executor/(.*)$': '<rootDir>/src/$1/index.ts',
    '^(\\.{1,2}/.*)\\.js$': '$1',
  },
  transformIgnorePatterns: [
    'node_modules/(?!(.*\\.mjs$))',
  ],
  transform: {
    '^.+\\.ts$': ['ts-jest', {
      useESM: true,
    }],
  },
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.d.ts',
  ],
  coverageDirectory: 'coverage',
  verbose: true,
};