import * as vscode from 'vscode';

// Define como é um item da lista
export class PromptItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly version: number,
        public readonly collapsibleState: vscode.TreeItemCollapsibleState
    ) {
        super(label, collapsibleState);
        this.tooltip = `${label} - v${version}`;
        this.description = `v${version}`;
        this.iconPath = new vscode.ThemeIcon('comment-discussion'); // Ícone de chat
    }
}

export class LangfusePromptsProvider implements vscode.TreeDataProvider<PromptItem> {
    
    // Evento para atualizar a lista quando algo mudar
    private _onDidChangeTreeData: vscode.EventEmitter<PromptItem | undefined | null | void> = new vscode.EventEmitter<PromptItem | undefined | null | void>();
    readonly onDidChangeTreeData: vscode.Event<PromptItem | undefined | null | void> = this._onDidChangeTreeData.event;

    constructor() {}

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: PromptItem): vscode.TreeItem {
        return element;
    }

    // AQUI É ONDE A MÁGICA ACONTECE
    async getChildren(element?: PromptItem): Promise<PromptItem[]> {
        
        // Se já tivermos expandindo um item, não retornamos nada por enquanto (lista simples)
        if (element) {
            return [];
        }

        // 1. Pegar credenciais (Configuração que criamos no passo 1)
        // Dentro do método getChildren...

        const config = vscode.workspace.getConfiguration('langfuseManager');
        // O trim() remove espaços do começo e fim automaticamente
        const pk = config.get<string>('publicKey')?.trim();
        const sk = config.get<string>('secretKey')?.trim();
        const baseUrl = config.get<string>('baseUrl')?.trim(); // Importante limpar a URL também

        console.log(`Tentando conectar com PK: ${pk?.substring(0, 5)}...`); // Log para debug

        if (!pk || !sk) {
            vscode.window.showErrorMessage('Langfuse: Chaves não encontradas ou vazias.');
            return [];
        }

        try {
            const auth = Buffer.from(`${pk}:${sk}`).toString('base64');
            
            // ... resto do fetch ...
            const response = await fetch(`${baseUrl}/api/public/v2/prompts`, {
                headers: {
                    'Authorization': `Basic ${auth}`
                }
            });

            if (!response.ok) {
                throw new Error(`Erro API: ${response.statusText}`);
            }

            const json: any = await response.json();
            
            // 3. Transformar dados da API em itens da lista
            // A API retorna { data: [...] }
            return json.data.map((prompt: any) => {
                return new PromptItem(
                    prompt.name, 
                    prompt.version, 
                    vscode.TreeItemCollapsibleState.None
                );
            });

        } catch (error) {
            vscode.window.showErrorMessage(`Erro ao carregar prompts: ${error}`);
            return [];
        }
    }
}