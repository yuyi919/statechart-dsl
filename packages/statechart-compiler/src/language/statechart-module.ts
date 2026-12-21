import { type Module, inject } from 'langium';
import {
    createDefaultModule,
    createDefaultSharedModule,
    type DefaultSharedModuleContext,
    type LangiumServices,
    type LangiumSharedServices,
    type PartialLangiumServices,
} from 'langium/lsp';
import { StatechartGeneratedModule, StatechartGeneratedSharedModule } from './generated/module.js';
import { StatechartScopeProvider } from './statechart-scope.js';
import { StatechartValidator, registerValidationChecks } from './statechart-validator.js';

export type StatechartAddedServices = {
    validation: {
        StatechartValidator: StatechartValidator;
    };
};

export type StatechartServices = LangiumServices & StatechartAddedServices;

export const StatechartModule: Module<StatechartServices, PartialLangiumServices & StatechartAddedServices> = {
    references: {
        ScopeProvider: (services) => new StatechartScopeProvider(services),
    },
    validation: {
        StatechartValidator: () => new StatechartValidator(),
    },
};

export function createStatechartServices(context: DefaultSharedModuleContext): {
    shared: LangiumSharedServices;
    Statechart: StatechartServices;
} {
    const shared = inject(
        createDefaultSharedModule(context),
        StatechartGeneratedSharedModule,
    );
    const Statechart = inject(
        createDefaultModule({ shared }),
        StatechartGeneratedModule,
        StatechartModule,
    );
    shared.ServiceRegistry.register(Statechart);
    registerValidationChecks(Statechart);
    if (!context.connection) {
        shared.workspace.ConfigurationProvider.initialized({});
    }
    return { shared, Statechart };
}
