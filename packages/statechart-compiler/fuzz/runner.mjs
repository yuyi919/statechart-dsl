#!/usr/bin/env node
/**
 * Multi-provider LLM Fuzzer & Campaign Runner for Statechart DSL.
 * Supports OpenAI, MiniMax (Global & CN), and any OpenAI-compatible endpoint
 * with arbitrary model selection and automatic Langium validate -> fix loop.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { EmptyFileSystem } from 'langium';
import { parseHelper } from 'langium/test';
import { createStatechartServices } from '../dist/language/statechart-module.mjs';
import { compileMachineToXState } from '../dist/cli/generator.mjs';

export const PROVIDER_PRESETS = {
    openai: {
        baseUrl: 'https://api.openai.com/v1',
        apiKeyEnv: 'OPENAI_API_KEY',
        defaultModel: 'gpt-4.1-mini',
    },
    minimax: {
        baseUrl: 'https://api.minimax.io/v1',
        apiKeyEnv: 'MINIMAX_API_KEY',
        defaultModel: 'MiniMax-M2.5',
    },
    'minimax-cn': {
        baseUrl: 'https://api.minimaxi.com/v1',
        apiKeyEnv: 'MINIMAX_API_KEY',
        defaultModel: 'MiniMax-M2.5',
    },
    custom: {
        baseUrl: process.env.LLM_BASE_URL || 'http://localhost:11434/v1',
        apiKeyEnv: 'LLM_API_KEY',
        defaultModel: process.env.LLM_MODEL || 'default',
    },
};

export function loadEnvFile(envPath) {
    if (!envPath || !fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf-8').split(/\r?\n/);
    for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith('#')) continue;
        const eq = line.indexOf('=');
        if (eq === -1) continue;
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
        if (!(key in process.env)) {
            process.env[key] = val;
        }
    }
}

export function resolveProviderConfig(opts = {}) {
    const provider = opts.provider || process.env.LLM_PROVIDER || 'openai';
    const preset = PROVIDER_PRESETS[provider] ?? PROVIDER_PRESETS.custom;
    const baseUrl = (opts.baseUrl || process.env.LLM_BASE_URL || preset.baseUrl).replace(/\/+$/, '');
    const model = opts.model || process.env.LLM_MODEL || preset.defaultModel;
    const apiKey = opts.apiKey || process.env.LLM_API_KEY || process.env[preset.apiKeyEnv] || '';
    const temperature = Number(opts.temperature ?? process.env.LLM_TEMPERATURE ?? 0.4);
    return { provider, baseUrl, model, apiKey, temperature };
}

export function extractCodeBlock(text) {
    const fenced = text.match(/```(?:statechart|sc|text)?\s*\n([\s\S]*?)```/i);
    return (fenced ? fenced[1] : text).trim();
}

async function callChatCompletion(config, messages) {
    const url = `${config.baseUrl}/chat/completions`;
    const headers = {
        'Content-Type': 'application/json',
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
    };
    const res = await fetch(url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
            model: config.model,
            temperature: config.temperature,
            messages,
        }),
    });
    if (!res.ok) {
        const errText = await res.text();
        throw new Error(`LLM HTTP ${res.status} (${config.provider}/${config.model}): ${errText}`);
    }
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string') {
        throw new Error(`Unexpected LLM response shape: ${JSON.stringify(data).slice(0, 300)}`);
    }
    return {
        content,
        usage: data?.usage ?? null,
    };
}

export async function gradeStatechart(source, campaign, parseFn, checkTsc = true) {
    const doc = await parseFn(source, { validation: true });
    const lexerErrors = doc.parseResult.lexerErrors.map(e => e.message);
    const parserErrors = doc.parseResult.parserErrors.map(e => e.message);
    const diagnostics = (doc.diagnostics ?? []).map(d => ({
        severity: d.severity === 1 ? 'error' : d.severity === 2 ? 'warning' : 'info',
        line: d.range.start.line + 1,
        message: d.message,
    }));
    const errors = diagnostics.filter(d => d.severity === 'error');

    // Negative campaign: must trigger expected diagnostic substring(s)
    if (campaign.expectErrorContains && campaign.expectErrorContains.length > 0) {
        if (lexerErrors.length > 0 || parserErrors.length > 0) {
            return { ok: false, stage: 'syntax', problems: [...lexerErrors, ...parserErrors] };
        }
        const allMsgs = diagnostics.map(d => d.message);
        const missing = campaign.expectErrorContains.filter(
            needle => !allMsgs.some(m => m.includes(needle)),
        );
        if (missing.length > 0) {
            return {
                ok: false,
                stage: 'diagnostics',
                problems: [
                    `Expected diagnostic(s) containing: ${missing.join(' | ')}`,
                    `Actual diagnostics: ${allMsgs.length ? allMsgs.join(' ; ') : '(none)'}`,
                ],
            };
        }
        return { ok: true, stage: 'passed', problems: [] };
    }

    // Positive campaign: zero syntax errors, zero validation errors, structural checks, tsc check
    if (lexerErrors.length > 0 || parserErrors.length > 0) {
        return { ok: false, stage: 'syntax', problems: [...lexerErrors, ...parserErrors] };
    }
    if (errors.length > 0) {
        return {
            ok: false,
            stage: 'diagnostics',
            problems: errors.map(e => `line ${e.line}: ${e.message}`),
        };
    }

    const model = doc.parseResult.value;
    if (!model?.machines?.length) {
        return { ok: false, stage: 'requirements', problems: ['No machine declaration found.'] };
    }

    for (const req of campaign.mustContain ?? []) {
        if (!source.includes(req)) {
            return {
                ok: false,
                stage: 'requirements',
                problems: [`Missing required construct/substring: ${req}`],
            };
        }
    }

    const tsCode = compileMachineToXState(model.machines[0], model);
    if (checkTsc) {
        const tmpDir = path.resolve('out/.fuzz-check');
        fs.mkdirSync(tmpDir, { recursive: true });
        const tmpFile = path.join(tmpDir, `${campaign.id}.machine.ts`);
        fs.writeFileSync(tmpFile, tsCode, 'utf-8');
        try {
            execFileSync(
                path.resolve('node_modules/.bin/tsc'),
                [
                    tmpFile,
                    '--noEmit',
                    '--target', 'ES2022',
                    '--module', 'NodeNext',
                    '--moduleResolution', 'NodeNext',
                    '--strict',
                    '--skipLibCheck',
                ],
                { stdio: 'pipe' },
            );
        } catch (err) {
            const out = (err.stdout?.toString() || '') + (err.stderr?.toString() || '');
            return { ok: false, stage: 'tsc', problems: [out.trim() || String(err)] };
        }
    }

    return { ok: true, stage: 'passed', problems: [], tsCode };
}

export async function runCampaigns({
    suitePath,
    providerConfig,
    maxAttempts = 3,
    runs = 1,
    outputDir = 'out/fuzz-corpus',
    checkTsc = true,
}) {
    const suite = JSON.parse(fs.readFileSync(suitePath, 'utf-8'));
    const grammarText = fs.readFileSync(path.resolve('src/language/statechart.langium'), 'utf-8');
    const skillPath = path.resolve('../../.agents/skills/write-statechart/SKILL.md');
    const skillText = fs.existsSync(skillPath) ? fs.readFileSync(skillPath, 'utf-8') : '';

    const services = createStatechartServices(EmptyFileSystem).Statechart;
    const parse = parseHelper(services);

    fs.mkdirSync(outputDir, { recursive: true });
    const reports = [];

    for (const campaign of suite.campaigns) {
        for (let runIdx = 1; runIdx <= runs; runIdx++) {
            const messages = [
                {
                    role: 'system',
                    content: [
                        'You are a DSL test program generator. Output ONLY a single fenced ```sc code block containing the complete Statechart DSL program.',
                        skillText ? `\n## DSL Skill Guide\n${skillText}` : '',
                        `\n## Langium Grammar Reference\n\`\`\`langium\n${grammarText}\n\`\`\``,
                    ].join('\n'),
                },
                {
                    role: 'user',
                    content: [
                        `Campaign: ${campaign.id}`,
                        `Task: ${campaign.description}`,
                        campaign.mustContain?.length
                            ? `Must include: ${campaign.mustContain.join(', ')}`
                            : '',
                        campaign.expectErrorContains?.length
                            ? `Negative test: intentionally violate the rule so the validator reports: ${campaign.expectErrorContains.join(', ')}`
                            : 'Must parse cleanly, pass all static validations, and compile to strict TypeScript.',
                    ]
                        .filter(Boolean)
                        .join('\n'),
                },
            ];

            let lastResult = { ok: false, stage: 'no_output', problems: [] };
            let lastCode = '';
            let attempts = 0;

            for (let attempt = 1; attempt <= maxAttempts; attempt++) {
                attempts = attempt;
                const { content } = await callChatCompletion(providerConfig, messages);
                lastCode = extractCodeBlock(content);
                messages.push({ role: 'assistant', content });

                lastResult = await gradeStatechart(lastCode, campaign, parse, checkTsc);
                if (lastResult.ok) {
                    const outFile = path.join(outputDir, `${campaign.id}.run${runIdx}.sc`);
                    fs.writeFileSync(outFile, lastCode + '\n', 'utf-8');
                    break;
                }

                messages.push({
                    role: 'user',
                    content: [
                        `Validation failed at stage '${lastResult.stage}':`,
                        ...lastResult.problems.map(p => `- ${p}`),
                        'Fix the .sc program and return ONLY the updated fenced ```sc block.',
                    ].join('\n'),
                });
            }

            reports.push({
                campaign: campaign.id,
                run: runIdx,
                provider: providerConfig.provider,
                model: providerConfig.model,
                ok: lastResult.ok,
                stage: lastResult.stage,
                attempts,
                problems: lastResult.problems,
            });
        }
    }

    const passed = reports.filter(r => r.ok).length;
    const summary = {
        provider: providerConfig.provider,
        model: providerConfig.model,
        total: reports.length,
        passed,
        passRate: reports.length ? Number((passed / reports.length).toFixed(3)) : 0,
        reports,
    };
    fs.writeFileSync(path.join(outputDir, 'report.json'), JSON.stringify(summary, null, 2), 'utf-8');
    return summary;
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
    const args = process.argv.slice(2);
    const getFlag = (name, fallback) => {
        const idx = args.indexOf(name);
        return idx !== -1 && args[idx + 1] ? args[idx + 1] : fallback;
    };

    const envFile = getFlag('--env', '.env');
    loadEnvFile(path.resolve(envFile));

    const providerConfig = resolveProviderConfig({
        provider: getFlag('--provider', undefined),
        model: getFlag('--model', undefined),
        baseUrl: getFlag('--base-url', undefined),
    });
    const suitePath = path.resolve(getFlag('--suite', 'fuzz/campaigns/statechart-suite.json'));
    const runs = Number(getFlag('--runs', '1'));
    const maxAttempts = Number(getFlag('--max-attempts', '3'));
    const outputDir = path.resolve(getFlag('--out', 'out/fuzz-corpus'));

    if (args.includes('--dry-run')) {
        console.log('Dry-run config:', { ...providerConfig, apiKey: providerConfig.apiKey ? '***' : '(empty)', suitePath, runs, maxAttempts });
        process.exit(0);
    }

    if (!providerConfig.apiKey && providerConfig.provider !== 'custom') {
        console.error(
            `Missing API key for provider '${providerConfig.provider}'. Set ${PROVIDER_PRESETS[providerConfig.provider]?.apiKeyEnv || 'LLM_API_KEY'} or pass --env <file>.`,
        );
        process.exit(1);
    }

    runCampaigns({ suitePath, providerConfig, maxAttempts, runs, outputDir })
        .then(summary => {
            console.log(
                `[${summary.provider}/${summary.model}] Passed ${summary.passed}/${summary.total} (${Math.round(summary.passRate * 100)}%)`,
            );
            for (const r of summary.reports) {
                console.log(
                    `  ${r.ok ? '✓' : '✗'} ${r.campaign} (run ${r.run}) — ${r.stage} in ${r.attempts} attempt(s)`,
                );
            }
            if (summary.passed < summary.total) process.exit(1);
        })
        .catch(err => {
            console.error(err);
            process.exit(1);
        });
}
