const fs = require('fs');

module.exports = async () => {
  if (process.env.SANDUQ_E2E_WEB) fs.rmSync(process.env.SANDUQ_E2E_WEB, { recursive: true, force: true });
};
