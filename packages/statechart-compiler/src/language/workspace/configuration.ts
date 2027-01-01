import { DefaultConfigurationProvider, type ConfigurationInitializedParams } from "langium"
import { DefaultLanguageServer } from "langium/lsp"
import type { InitializeParams } from "vscode-languageserver"

// The ability to answer workspace/configuration does not imply support for
// dynamic registration. Keep Langium's section handling in both cases.
export class ModuleConfigurationProvider extends DefaultConfigurationProvider {
  private dynamic = false

  override initialize(params: InitializeParams) {
    super.initialize(params)
    this.dynamic =
      params.capabilities.workspace?.didChangeConfiguration?.dynamicRegistration === true
  }

  override initialized({ register, ...params }: ConfigurationInitializedParams) {
    return super.initialized(this.dynamic && register ? { ...params, register } : params)
  }
}

export class ModuleLanguageServer extends DefaultLanguageServer {
  protected override buildInitializeResult(params: InitializeParams) {
    const result = super.buildInitializeResult(params)
    const folders = result.capabilities.workspace?.workspaceFolders
    const client = params.capabilities.workspace
    // Advertise the subscription statically so the connection never has
    // to send client/registerCapability to a pull-only client.
    if (folders && client?.configuration && client.workspaceFolders)
      folders.changeNotifications = true
    return result
  }
}
