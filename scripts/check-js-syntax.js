const fs = require('fs');
const vm = require('vm');

const files = ['engine.js', 'audit.js', 'app.js'];

try {
    for (const file of files) {
        const scriptContent = fs.readFileSync(file, 'utf8');
        new vm.Script(scriptContent, { filename: file });
    }
    console.log(`✅ JavaScript Syntax OK (${files.join(', ')})`);
} catch (e) {
    console.error('❌ JavaScript Syntax Error:');
    console.error(e.message);
    process.exit(1);
}