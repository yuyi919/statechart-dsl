import ts from "ts-compiler"

export const sourcePattern = "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"

export type ModuleReference = {
  readonly id: string
  readonly typeOnly: boolean
  readonly reExport: boolean
}

type SourceImport = ModuleReference | { readonly computed: true }

export function imports(source: string, path: string): SourceImport[] {
  const ast = ts.createSourceFile(path, source, ts.ScriptTarget.Latest)
  const result: SourceImport[] = []

  function visit(node: ts.Node): void {
    let declaration: ts.Node | undefined
    let typeOnly = false
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      declaration = node.moduleSpecifier
      typeOnly = ts.isImportDeclaration(node) ? !!node.importClause?.isTypeOnly : node.isTypeOnly
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      declaration = node.argument.literal
      typeOnly = true
    } else if (ts.isExternalModuleReference(node)) {
      declaration = node.expression
    } else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === "require"))
    ) {
      const input = node.arguments[0]
      if (input && ts.isStringLiteralLike(input))
        result.push({ id: input.text, typeOnly: false, reExport: false })
      else result.push({ computed: true })
    }
    if (declaration && ts.isStringLiteralLike(declaration))
      result.push({ id: declaration.text, typeOnly, reExport: ts.isExportDeclaration(node) })
    ts.forEachChild(node, visit)
  }

  visit(ast)
  return result
}
