// Visible, slowed down run for a demo: same suites, a real browser window on the desktop.
import base from './playwright.config.js';

export default {
    ...base,
    timeout: 180000,
    use: {
        ...base.use,
        headless: false,
        viewport: { width: 1280, height: 1000 },
        launchOptions: { slowMo: 500 }
    },
    reporter: [['list']]
};
