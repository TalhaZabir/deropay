module.exports = {
  moduleFileExtensions: ['js', 'json', 'ts'],
  rootDir: '.',
  testRegex: '.*\\.spec\\.ts$',
  transform: {
    '^.+\\.ts$': 'ts-jest',
  },
  moduleNameMapper: {
    '^@deropay/shared$': '<rootDir>/../../packages/shared/src/index.ts',
  },
  testEnvironment: 'node',
  testTimeout: 30000,
};
