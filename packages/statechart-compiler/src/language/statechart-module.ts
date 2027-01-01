import { StatechartDocumentValidator } from "./statechart-document-validator.js"
import { StatechartCodeActions } from "./statechart-code-actions.js"
import { StatechartFormatter } from "./statechart-formatter.js"
import { StatechartHoverProvider } from "./statechart-hover.js"
import { StatechartSemanticTokenProvider } from "./statechart-semantic-tokens.js"
import { StatechartCompletionProvider } from "./statechart-completion.js"
import { StatechartDefinitionProvider, StatechartReferences } from "./editor-symbols.js"
import { StatechartRenameProvider } from "./symbol-rename.js"
import { ModuleDocumentBuilder } from "./workspace/document-builder.js"
import { ModuleConfigurationProvider, ModuleLanguageServer } from "./workspace/configuration.js"
import {
  type Module,
  inject,
  URI,
  DefaultWorkspaceManager,
  EmptyFileSystem,
  type FileSystemNode,
} from "langium"
import {
  createDefaultModule,
  createDefaultSharedModule,
  type DefaultSharedModuleContext,
  type LangiumServices,
  type LangiumSharedServices,
  type PartialLangiumServices,
} from "langium/lsp"
import { StatechartGeneratedModule, StatechartGeneratedSharedModule } from "./generated/module.js"
import { StatechartScopeProvider } from "./statechart-scope.js"
import { StatechartValidator, registerValidator } from "./statechart-validator.js"

export type StatechartAddedServices = {
  validation: {
    StatechartValidator: StatechartValidator
  }
}

export type StatechartServices = LangiumServices & StatechartAddedServices

export function registerValidationChecks(services: StatechartServices): void {
  registerValidator(services.validation.ValidationRegistry, services.validation.StatechartValidator)
}

export const StatechartModule: Module<
  StatechartServices,
  PartialLangiumServices & StatechartAddedServices
> = {
  lsp: {
    Formatter: () => new StatechartFormatter(),
    HoverProvider: (services) => new StatechartHoverProvider(services),
    SemanticTokenProvider: (services) => new StatechartSemanticTokenProvider(services),
    DefinitionProvider: (services) => new StatechartDefinitionProvider(services),
    RenameProvider: (services) =>
      new StatechartRenameProvider(
        services,
        () => createStatechartServices(EmptyFileSystem).shared.workspace,
      ),
    CompletionProvider: (services) => new StatechartCompletionProvider(services),
    CodeActionProvider: (services) =>
      new StatechartCodeActions(
        services,
        () => createStatechartServices(EmptyFileSystem).shared.workspace,
      ),
  },
  references: {
    References: (services) => new StatechartReferences(services),
    ScopeProvider: (services) => new StatechartScopeProvider(services),
  },
  validation: {
    DocumentValidator: (services) => new StatechartDocumentValidator(services),
    StatechartValidator: () => new StatechartValidator(),
  },
}

class ModuleWorkspaceManager extends DefaultWorkspaceManager {
  override shouldIncludeEntry(entry: FileSystemNode): boolean {
    return (entry.isFile && entry.uri.path.endsWith(".sc")) || super.shouldIncludeEntry(entry)
  }
}

export function createStatechartServices(context: DefaultSharedModuleContext): {
  shared: LangiumSharedServices
  Statechart: StatechartServices
} {
  const shared = inject(createDefaultSharedModule(context), StatechartGeneratedSharedModule, {
    lsp: {
      LanguageServer: (services: LangiumSharedServices) => new ModuleLanguageServer(services),
    },
    workspace: {
      ConfigurationProvider: (services: LangiumSharedServices) =>
        new ModuleConfigurationProvider(services),
      WorkspaceManager: (services: LangiumSharedServices) => new ModuleWorkspaceManager(services),
      DocumentBuilder: (services: LangiumSharedServices) => new ModuleDocumentBuilder(services),
    },
  })
  const Statechart = inject(
    createDefaultModule({ shared }),
    StatechartGeneratedModule,
    StatechartModule,
  )
  shared.ServiceRegistry.register(Statechart)
  registerValidationChecks(Statechart)
  if (context.connection) {
    // Discard unsaved exports when the editor releases its text buffer.
    const { TextDocuments, WorkspaceManager, WorkspaceLock, DocumentBuilder, FileSystemProvider } =
      shared.workspace
    TextDocuments.onDidClose(async ({ document }) => {
      const uri = URI.parse(document.uri)
      await WorkspaceManager.ready
      await WorkspaceLock.write(async (token) => {
        if (TextDocuments.get(uri)) return
        if (uri.scheme === "file" && (await FileSystemProvider.exists(uri)))
          await DocumentBuilder.update([uri], [], token)
        else await DocumentBuilder.update([], [uri], token)
      })
    })
  }
  if (!context.connection) {
    void shared.workspace.ConfigurationProvider.initialized({})
  }
  return { shared, Statechart }
}
