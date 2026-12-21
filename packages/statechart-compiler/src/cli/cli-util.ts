import type { AstNode, LangiumCoreServices, LangiumDocument } from 'langium';
import chalk from 'chalk';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { URI } from 'langium';

export async function extractDocument(fileName: string, services: LangiumCoreServices): Promise<LangiumDocument> {
    const extensions = services.LanguageMetaData.fileExtensions;
    if (!extensions.includes(path.extname(fileName))) {
        console.error(chalk.yellow(`Please choose a file with one of these extensions: ${extensions.join(', ')}.`));
        process.exit(1);
    }

    if (!fs.existsSync(fileName)) {
        console.error(chalk.red(`File ${fileName} does not exist.`));
        process.exit(1);
    }

    const document = await services.shared.workspace.LangiumDocuments.getOrCreateDocument(
        URI.file(path.resolve(fileName)),
    );
    await services.shared.workspace.DocumentBuilder.build([document], { validation: true });
    return document;
}

export async function extractAstNode<T extends AstNode>(
    fileName: string,
    services: LangiumCoreServices,
): Promise<{ model: T; document: LangiumDocument }> {
    const document = await extractDocument(fileName, services);
    const diagnostics = document.diagnostics ?? [];
    const errors = diagnostics.filter(d => d.severity === 1);
    const warnings = diagnostics.filter(d => d.severity === 2);

    for (const w of warnings) {
        console.warn(
            chalk.yellow(
                `warning line ${w.range.start.line + 1}:${w.range.start.character + 1} - ${w.message}`,
            ),
        );
    }

    if (errors.length > 0) {
        console.error(chalk.red('Validation errors found:'));
        for (const err of errors) {
            console.error(
                chalk.red(
                    `  error line ${err.range.start.line + 1}:${err.range.start.character + 1} - ${err.message}`,
                ),
            );
        }
        process.exit(1);
    }

    return { model: document.parseResult.value as T, document };
}
