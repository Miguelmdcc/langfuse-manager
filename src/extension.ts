import * as vscode from 'vscode';
import { LangfusePromptsProvider } from './PromptProvider';
import { SetupPanel } from './SetupPanel';
import { PromptDetailsProvider } from './PromptDetailsProvider';

export async function activate(context: vscode.ExtensionContext) {
    
    // 1. Instancia o Provider da lista
    const promptsProvider = new LangfusePromptsProvider(context.secrets);
    context.subscriptions.push(vscode.window.registerTreeDataProvider(
        'langfuse-prompts-list',
        promptsProvider
    ));    // 2. Instancia o Details Provider (Sidebar)
    const detailsProvider = new PromptDetailsProvider(context.extensionUri, context.secrets);
    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
            PromptDetailsProvider.viewType,
            detailsProvider
        )
    );

    // 3. Comando para abrir a tela de configuração
    context.subscriptions.push(
        vscode.commands.registerCommand('langfuseManager.configure', () => {
            SetupPanel.createOrShow(context.extensionUri, context.secrets);
        })
    );

    // 4. Comando de Refresh
    context.subscriptions.push(vscode.commands.registerCommand('langfuseManager.refreshEntry', () => {
        promptsProvider.refresh();
    }));

    // 5. Comando para abrir o visualizador de prompt na sidebar
    context.subscriptions.push(vscode.commands.registerCommand('langfuseManager.openPrompt', async (promptName: string, selection?: { value: string | number, kind: 'label' | 'version' }) => {
        try {
            await vscode.commands.executeCommand('langfuse-prompt-details.focus');
            await detailsProvider.showPrompt(promptName, selection);
        } catch (error) {
            console.error('Failed to open prompt:', error);
            vscode.window.showErrorMessage(`Failed to open prompt: ${error instanceof Error ? error.message : String(error)}`);
        }
    }));
}

export function deactivate() {}