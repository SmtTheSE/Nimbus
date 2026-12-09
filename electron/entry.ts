/**
 * Nimbus's entry point. Normally it loads the app (main.ts). Started with --nimbus-showme-helper it is
 * instead the small macOS helper that draws Show me (show-me-helper.ts), and loads nothing else.
 */
if (process.argv.includes('--nimbus-showme-helper')) await import('./show-me-helper.ts');
else await import('./main.ts');
