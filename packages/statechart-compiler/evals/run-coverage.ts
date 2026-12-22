import { analyzeCorpus, exampleCorpus } from "./coverage.js"
const report = await analyzeCorpus(exampleCorpus())
console.log(JSON.stringify(report, null, 2))
if (report.scope.invalid.length) process.exitCode = 1
