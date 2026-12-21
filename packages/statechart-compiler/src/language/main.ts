#!/usr/bin/env node
import { startLanguageServer } from 'langium/lsp';
import { NodeFileSystem } from 'langium/node';
import { createConnection, ProposedFeatures } from 'vscode-languageserver/node.js';
import { createStatechartServices } from './statechart-module.js';

const connection = createConnection(ProposedFeatures.all);
const { shared } = createStatechartServices({ connection, ...NodeFileSystem });
startLanguageServer(shared);
