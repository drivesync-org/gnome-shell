const { spawnSync } = require('node:child_process');
const path = require('node:path');

const result = spawnSync('make', ['publish-devel'], {
    cwd: path.resolve(__dirname, '..'),
    stdio: 'inherit',
});
if (result.error) {
    console.error(result.error.message);
}
process.exitCode = result.status ?? 1;
