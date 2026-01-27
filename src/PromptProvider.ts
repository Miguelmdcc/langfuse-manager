import * as vscode from 'vscode';

// Cria canal de logs para debug
const logger = vscode.window.createOutputChannel("Langfuse Manager");

// Define como é um item da lista
export class PromptItem extends vscode.TreeItem {
    constructor(
        public readonly label: string,
        public readonly type: 'folder' | 'prompt',
        public readonly collapsibleState: vscode.TreeItemCollapsibleState,
        public readonly promptData?: any // guarda dados extras
    ) {
        super(label, collapsibleState);
        
        if (type === 'folder') {
            this.iconPath = new vscode.ThemeIcon('symbol-folder');
            this.contextValue = 'prompt-folder';
            this.tooltip = `Prompt: ${label}`;
        } else {
            this.iconPath = new vscode.ThemeIcon('git-commit');
            this.contextValue = 'prompt-item';
            
            if (promptData && promptData.name) {
                this.description = promptData.displayVersion; 
                this.tooltip = `${promptData.kind === 'version' ? 'Versão' : 'Label'} ${promptData.displayVersion} • ${promptData.type || 'text'}`;
                // Ao clicar, abre o painel de detalhes deste prompt
                this.command = {
                    command: 'langfuseManager.openPrompt', 
                    title: 'Ver Prompt',
                    arguments: [promptData.name, { value: promptData.value, kind: promptData.kind }] 
                };
            } else {
                // Fallback seguro caso promptData seja inválido
                this.description = 'Unknown';
                this.tooltip = 'Dados do prompt inválidos';
                this.command = { 
                    command: '', 
                    title: '' 
                };
            }
        }
    }
}

export class LangfusePromptsProvider implements vscode.TreeDataProvider<PromptItem> {
    
    private _onDidChangeTreeData: vscode.EventEmitter<PromptItem | undefined | null | void> = new vscode.EventEmitter<PromptItem | undefined | null | void>();
    readonly onDidChangeTreeData: vscode.Event<PromptItem | undefined | null | void> = this._onDidChangeTreeData.event;

    constructor(private secretStorage: vscode.SecretStorage) {}

    refresh(): void {
        this._onDidChangeTreeData.fire();
    }

    getTreeItem(element: PromptItem): vscode.TreeItem {
        return element;
    }

    async getChildren(element?: PromptItem): Promise<PromptItem[]> {
        
        // Obter credenciais
        const pk = await this.secretStorage.get('langfuse.publicKey');
        const sk = await this.secretStorage.get('langfuse.secretKey');

        if (!pk || !sk) {
            return [];
        }

        // =========================================================
        // CASO 1: Expandindo uma pasta (buscando versões do prompt)
        // =========================================================
        if (element && element.type === 'folder') {
            try {
                // Busca especificamente esse prompt pelo nome.
                const prompts = await this.fetchPrompts(pk, sk, element.label);
                
                // Tenta encontrar labels e versões
                let labelsSet = new Set<string>();
                let versionsSet = new Set<number>();
                let promptType = 'text';

                prompts.forEach((p: any) => {
                    if (p.name === element.label) {
                        if (Array.isArray(p.labels)) {
                            p.labels.forEach((l: string) => labelsSet.add(l));
                        }
                        if (p.version !== undefined && p.version !== null) {
                            versionsSet.add(Number(p.version));
                        }
                        if (p.type) {
                        promptType = p.type;
                    }
                    }
                });

                let labels = Array.from(labelsSet).sort();
                let versions = Array.from(versionsSet).sort((a, b) => b - a);

                if (labels.length === 0 && versions.length === 0) {
                    labels = ["latest"];
                }

                const items: PromptItem[] = [];

                // Labels
                labels.forEach(l => {
                    items.push(new PromptItem(
                        l,
                        'prompt',
                        vscode.TreeItemCollapsibleState.None,
                        { 
                            displayVersion: l, 
                            value: l, 
                            kind: 'label', 
                            name: element.label, 
                            type: promptType 
                        }
                    ));
                });

                // Versões
                versions.forEach(v => {
                    items.push(new PromptItem(
                        `v${v}`,
                        'prompt',
                        vscode.TreeItemCollapsibleState.None,
                        { 
                            displayVersion: `v${v}`, 
                            value: v, 
                            kind: 'version', 
                            name: element.label, 
                            type: promptType 
                        }
                    ));
                });

                return items;
            } catch (error) {
                vscode.window.showErrorMessage(`Erro ao carregar versões: ${error}`);
                logger.appendLine(`Error getting children: ${error}`);
                return [];
            }
        }

        // =========================================================
        // CASO 2: Raiz (buscando nomes únicos dos prompts)
        // =========================================================
        if (!element) {
            try {
                // Busca todos os prompts
                const allPrompts = await this.fetchPrompts(pk, sk);
                
                // Extrai nomes únicos, filtrando nomes inválidos
                const uniqueNames = Array.from(new Set(
                    allPrompts
                        .map((p: any) => p.name)
                        .filter((n: any) => typeof n === 'string' && n.trim().length > 0)
                ));
                
                if (uniqueNames.length === 0) {
                    logger.appendLine("Nenhum prompt encontrado na API.");
                }

                return uniqueNames.sort().map(name => {
                    const item = new PromptItem(
                        name,
                        'folder',
                        vscode.TreeItemCollapsibleState.Collapsed
                    );
                    // Permite clicar na pasta para abrir o painel direto (além de expandir)
                    item.command = {
                        command: 'langfuseManager.openPrompt',
                        title: 'Abrir Prompt',
                        arguments: [name]
                    };
                    return item;
                });
            } catch (error) {
                vscode.window.showErrorMessage(`Erro ao carregar lista: ${error}`);
                logger.appendLine(`Error fetching prompts list: ${error}`);
                return [];
            }
        }

        return [];
    }

    // Método auxiliar para buscar na API
    private async fetchPrompts(pk: string, sk: string, nameFilter?: string): Promise<any[]> {
        const config = vscode.workspace.getConfiguration('langfuseManager');
        const baseUrl = config.get<string>('baseUrl')?.trim() || 'https://us.cloud.langfuse.com';

        const auth = Buffer.from(`${pk}:${sk}`).toString('base64');
        
        let url = `${baseUrl}/api/public/v2/prompts`;
        if (nameFilter) {
            url += `?name=${encodeURIComponent(nameFilter)}`;
        }

        logger.appendLine(`Fetching Prompts: ${url}`);

        const REQUEST_TIMEOUT_MS = 10000;
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

        try {
            const response = await fetch(url, {
                signal: controller.signal,
                headers: {
                    'Authorization': `Basic ${auth}`
                }
            });

            if (!response.ok) {
                const text = await response.text();
                logger.appendLine(`API Error: ${response.status} - ${text}`);
                throw new Error(`Status ${response.status}: ${response.statusText}`);
            }

            const json: any = await response.json();
            const data = json.data || json;
            
            logger.appendLine(`Success. Found ${(Array.isArray(data) ? data.length : 1)} items.`);
            
            return Array.isArray(data) ? data : [data];
        } catch (e: any) {
            if (e.name === 'AbortError') {
                logger.appendLine(`Fetch Exception: Request timed out after ${REQUEST_TIMEOUT_MS}ms`);
                throw new Error(`Request timed out after ${REQUEST_TIMEOUT_MS}ms`);
            }
            logger.appendLine(`Fetch Exception: ${e.message}`);
            throw e;
        } finally {
            clearTimeout(timeoutId);
        }
    }
}
