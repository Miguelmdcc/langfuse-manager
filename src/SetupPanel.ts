import * as vscode from 'vscode';

export class SetupPanel {
    public static currentPanel: SetupPanel | undefined;
    public static readonly viewType = 'langfuseSetup';

    private readonly _panel: vscode.WebviewPanel;
    private readonly _extensionUri: vscode.Uri;

    public static createOrShow(extensionUri: vscode.Uri, secretStorage: vscode.SecretStorage) {
        const column = vscode.window.activeTextEditor
            ? vscode.ViewColumn.One
            : undefined;

        // Se já existe, mostra ela
        if (SetupPanel.currentPanel) {
            SetupPanel.currentPanel._panel.reveal(column);
            return;
        }

        // Cria o painel
        const panel = vscode.window.createWebviewPanel(
            SetupPanel.viewType,
            'Configurar Langfuse',
            column || vscode.ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots: [vscode.Uri.joinPath(extensionUri, 'media')]
            }
        );

        SetupPanel.currentPanel = new SetupPanel(panel, extensionUri, secretStorage);
    }

    private constructor(panel: vscode.WebviewPanel, extensionUri: vscode.Uri, private secretStorage: vscode.SecretStorage) {
        this._panel = panel;
        this._extensionUri = extensionUri;

        // Define o HTML
        this._panel.webview.html = this._getHtmlForWebview();

        // Escuta quando o usuário clica em "Salvar"
        this._panel.webview.onDidReceiveMessage(
            async (message) => {
                switch (message.command) {
                    case 'saveKeys':
                        await this.saveSettings(message.pk, message.sk);
                        vscode.window.showInformationMessage('Langfuse configurado com sucesso!');
                        this._panel.dispose();
                        return;
                }
            },
            null,
            []
        );

        // Limpa a referência quando fechar
        this._panel.onDidDispose(() => this.dispose(), null, []);
    }

    private async saveSettings(pk: string, sk: string) {
        // Salva no SecretStorage (Cofre seguro)
        await this.secretStorage.store('langfuse.publicKey', pk.trim());
        await this.secretStorage.store('langfuse.secretKey', sk.trim());
        
        vscode.commands.executeCommand('langfuseManager.refreshEntry');
    }

    public dispose() {
        SetupPanel.currentPanel = undefined;
        // Panel is already disposed when called from onDidDispose
    }
    private _getHtmlForWebview() {
        return `<!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <style>
                body {
                    padding: 20px;
                    color: var(--vscode-editor-foreground);
                    background-color: var(--vscode-editor-background);
                    font-family: var(--vscode-font-family);
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                }
                .container {
                    max-width: 500px;
                    width: 100%;
                    background: var(--vscode-sideBar-background);
                    padding: 30px;
                    border-radius: 8px;
                    box-shadow: 0 4px 6px rgba(0,0,0,0.3);
                }
                h1 { margin-bottom: 20px; text-align: center; }
                input {
                    width: 100%;
                    padding: 10px;
                    margin-bottom: 15px;
                    background: var(--vscode-input-background);
                    color: var(--vscode-input-foreground);
                    border: 1px solid var(--vscode-input-border);
                    border-radius: 4px;
                    box-sizing: border-box; 
                }
                button {
                    width: 100%;
                    padding: 10px;
                    background: var(--vscode-button-background);
                    color: var(--vscode-button-foreground);
                    border: none;
                    border-radius: 4px;
                    cursor: pointer;
                    font-weight: bold;
                }
                button:hover {
                    background: var(--vscode-button-hoverBackground);
                }
                .note {
                    font-size: 0.8em;
                    opacity: 0.8;
                    margin-bottom: 20px;
                    text-align: center;
                }
            </style>
        </head>
        <body>
            <div class="container">
                <h1>Conectar Langfuse 🧬</h1>
                <p class="note">Insira suas chaves de API para gerenciar seus prompts diretamente no VS Code.</p>
                
                <label>Public Key</label>
                <input type="text" id="pk" placeholder="pk-lf-...">

                <label>Secret Key</label>
                <input type="password" id="sk" placeholder="sk-lf-...">

                <button onclick="save()">Salvar e Conectar</button>
            </div>

            <script>
                const vscode = acquireVsCodeApi();
                
                function save() {
                    const pk = document.getElementById('pk').value;
                    const sk = document.getElementById('sk').value;
                    
                    if(!pk || !sk) {
                        return; // Validação simples
                    }

                    vscode.postMessage({
                        command: 'saveKeys',
                        pk: pk,
                        sk: sk
                    });
                }
            </script>
        </body>
        </html>`;
    }
}