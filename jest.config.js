export default {
    testEnvironment: "jest-environment-jsdom",
    setupFilesAfterEnv: ["<rootDir>/tests/support/page-language.js"],
    moduleNameMapper: {
        "^src/(.*)$": "<rootDir>/src/$1",
    },
    transform: {},
};
