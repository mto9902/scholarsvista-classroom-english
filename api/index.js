import { Store } from '../server/store.js';
import { createApp } from '../server/app.js';

const store = new Store();
const app = createApp(store);

export default app;
