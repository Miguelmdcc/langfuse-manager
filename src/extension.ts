import * as vscode from 'vscode';
import { LangfusePromptsProvider } from './PromptProvider';
import { SetupPanel } from './SetupPanel'; // <--- Importe a classe nova

export function activate(context: vscode.ExtensionContext) {
    
    // 1. Instancia o Provider da lista
    const promptsProvider = new LangfusePromptsProvider();
    vscode.window.registerTreeDataProvider(
        'langfuse-prompts-list',
        promptsProvider
    );

    // 2. Comando para abrir a tela de configuração manualmente (se o user quiser mudar a chave depois)
    context.subscriptions.push(
        vscode.commands.registerCommand('langfuseManager.configure', () => {
            SetupPanel.createOrShow(context.extensionUri);
        })
    );

    // 3. Comando de Refresh
    vscode.commands.registerCommand('langfuseManager.refreshEntry', () => {
        promptsProvider.refresh();
    });

    // === LÓGICA DE VERIFICAÇÃO INICIAL ===
    const config = vscode.workspace.getConfiguration('langfuseManager');
    const pk = config.get<string>('publicKey');
    const sk = config.get<string>('secretKey');

    // Se faltar alguma chave, abre a tela de setup automaticamente
    if (!pk || !sk || pk === "" || sk === "") {
        vscode.window.showInformationMessage('Bem-vindo ao Langfuse Manager! Por favor, configure suas chaves.');
        SetupPanel.createOrShow(context.extensionUri);
    }
}

export function deactivate() {}