// Preloaded before the built BFF: the committed config is all mock, which NODE_ENV=production refuses without this key
require('@config/shop').config.allowDemoInProduction = true
