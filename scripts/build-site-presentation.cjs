'use strict';
// Publish the existing page content with clean URLs and complete metadata.
// This deliberately does not invoke content/dashboard generators: their output
// belongs to the corresponding feature release, not a routing/branding release.
const path = require('node:path');
const root = path.resolve(__dirname, '..');
require('./build-news-seo.cjs').build(root);
require('./build-product-seo.cjs').build(root);
require('./build-catalog-presentation.cjs').build(root);
require('./build-product-social.cjs').build(root);
require('./build-site-metadata.cjs').build(root);
require('./build-adsense-verification.cjs').build(root);
require('./build-clean-urls.cjs').build(root);
require('./build-discovery-links.cjs').build(root);
require('./build-release-assets.cjs').build(root);
require('./build-seo-inventory.cjs').build(root);
