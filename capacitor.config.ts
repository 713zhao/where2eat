import type { CapacitorConfig } from '@capacitor/cli';

// The iPhone app: the built web app (dist/) runs inside the app; only the /api calls go to the live site
// (see src/api/backend.ts). The bundle ID can't change after the first App Store upload.
const config: CapacitorConfig = {
  appId: 'com.where2eat.roulette',
  appName: 'Where2Eat',
  webDir: 'dist',
  backgroundColor: '#fff7ed',
  ios: { contentInset: 'never', backgroundColor: '#fff7ed' },
};

export default config;
