export default {
  testEnvironment: 'node',
  transform: {
    '/node_modules/.+\\.m?js$': '<rootDir>/test/esm.transform.js',
    '^.+\\.[tj]sx?$': [
      'ts-jest',
      { tsconfig: '<rootDir>/tsconfig.test.json', diagnostics: false },
    ],
  },
  transformIgnorePatterns: [
    '/node_modules/(?!(.+/node_modules/)?(@asamuzakjp|@csstools|@exodus|dom-serializer|domelementtype|domhandler|domutils|entities|parse5)/)',
  ],
  // Frontend specs render the actual components, including their JSX.
  moduleFileExtensions: ['ts', 'js', 'json', 'tsx'],
  moduleNameMapper: {
    '^@gitroom/nestjs-libraries/(.*)$': '<rootDir>/libraries/nestjs-libraries/src/$1',
    '^@gitroom/helpers/(.*)$': '<rootDir>/libraries/helpers/src/$1',
    '^@gitroom/backend/(.*)$': '<rootDir>/apps/backend/src/$1',
    '^@gitroom/orchestrator/(.*)$': '<rootDir>/apps/orchestrator/src/$1',
    '^@gitroom/frontend/(.*)$': '<rootDir>/apps/frontend/src/$1',
    '^@gitroom/react/(.*)$': '<rootDir>/libraries/react-shared-libraries/src/$1',
    '^@gitroom/plugins/(.*)$': '<rootDir>/libraries/plugins/src/$1',
    '^@postdelegate/node$': '<rootDir>/apps/sdk/src/index.ts',
  },
  testMatch: [
    '<rootDir>/apps/*/src/**/*.spec.ts',
    '<rootDir>/libraries/*/src/**/*.spec.ts',
  ],
};
