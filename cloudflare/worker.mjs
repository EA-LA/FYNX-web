import routes from '../assets/config/url-routes.json' with { type: 'json' };
import { routeRequest } from './redirects.mjs';
export default {
  fetch(request) { return routeRequest(request, routes); }
};
