const fs = require('fs');
const vm = require('vm');

const files = ['engine.js', 'audit.js', 'app.js'];
let currentFile = '';

try {
    for (const file of files) {
        currentFile = file;
        const scriptContent = fs.readFileSync(file, 'utf8');
        new vm.Script(scriptContent, { filename: file });
    }
    console.log(`✅ JavaScript Syntax OK (${files.join(', ')})`);
} catch (e) {
    console.error(`❌ JavaScript Syntax Error in ${currentFile || 'unknown file'}:`);
    console.error(e.stack || e.message);
    process.exit(1);
}