import { Router } from '@vaadin/router';

import { getAbsoluteBase } from './getAbsoluteBase.js';

const outlet = document.getElementById('outlet')!;
const base = getAbsoluteBase();

const router = new Router(outlet, { baseUrl: base });
router.setRoutes([
	{ path: '/', component: 'index-page' },
	{ path: '/changelog', component: 'changelog-page' },
	{ path: '/users', component: 'users-page' },
	{ path: '/user/:id', component: 'user-page' },
	{ path: '/season/:id', component: 'season-page' },
	{ path: '/seasons', component: 'seasons-page' },
	{ path: '/seasons/:seasonId/achievements', component: 'achievement-builder-page' },
	{ path: '/sessions', component: 'sessions-page' },
	{ path: '/history', component: 'match-history-page' },
	{ path: '/spectate/:id', component: 'spectate-game-page' },
]);
