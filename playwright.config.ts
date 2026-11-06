import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: false,
  retries: 0,
  workers: 3,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4300',
  },
  webServer: [
    {
      // One process serves the Jira (3000), GitHub (3001) and Graph (3002) mocks; waiting for the
      // last one means a stale mock server without Graph fails loudly instead of being reused.
      command: 'npm run mock-server',
      port: 3002,
      reuseExistingServer: true,
    },
    {
      command: 'npx ng serve --port 4300',
      url: 'http://localhost:4300',
      reuseExistingServer: true,
      timeout: 180000,
    },
  ],
  projects: [
    {
      name: 'desktop-light',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        colorScheme: 'light',
      },
    },
    {
      name: 'desktop-dark',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'laptop-light',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1024, height: 768 },
        colorScheme: 'light',
      },
    },
    {
      name: 'laptop-dark',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1024, height: 768 },
        colorScheme: 'dark',
      },
    },
    {
      name: 'phone-light',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        colorScheme: 'light',
      },
    },
    {
      name: 'phone-dark',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 390, height: 844 },
        colorScheme: 'dark',
      },
    },
  ],
});
