// Unit tests load the shop, which starts only with its vendors' variables set: the boot tests' stand-ins
const { useStandIns } = require('./stand-ins.cjs')
useStandIns(require('@config/shop').installed)
