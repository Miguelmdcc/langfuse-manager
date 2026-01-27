import * as vscode from 'vscode';
import { LangfuseClient, PromptObject } from './LangfuseClient';

export class PromptDetailsProvider implements vscode.WebviewViewProvider {
    public static readonly viewType = 'langfuse-prompt-details';
    private _view?: vscode.WebviewView;
    private _currentPromptName?: string;
    
    // Estado: Agora suporta labels e versões misturadas na mesma lista
    private _optionsList: { label: string, value: string | number, kind: 'label' | 'version' }[] = [];
    private _currentVersionData: PromptObject | null = null; 
    private _selectedOptionIndex: number = 0;

    constructor(
        private readonly _extensionUri: vscode.Uri,
        private readonly _secretStorage: vscode.SecretStorage
    ) {}

    public resolveWebviewView(
        webviewView: vscode.WebviewView,
        context: vscode.WebviewViewResolveContext,
        _token: vscode.CancellationToken,
    ) {
        this._view = webviewView;
        webviewView.webview.options = {
            enableScripts: true,
            localResourceRoots: [this._extensionUri]
        };

        webviewView.webview.html = this._getHtmlForWebview(false);

        webviewView.webview.onDidReceiveMessage(async (data) => {
            switch (data.command) {
                case 'switchOption':
                    await this.switchOption(data.index);
                    break;
            }
        });
    }

    public async showPrompt(promptName: string, initialSelection?: { value: string | number, kind: 'label' | 'version' }) {
        this._currentPromptName = promptName;
        
        if (this._view) {
            this._view.show?.(true); 
            this._view.webview.html = this._getHtmlForWebview(true); // Loading...
            await this.loadPromptMeta(promptName, initialSelection);
        }
    }

    private async getClient(): Promise<LangfuseClient> {
        const pk = await this._secretStorage.get('langfuse.publicKey');
        const sk = await this._secretStorage.get('langfuse.secretKey');
        const config = vscode.workspace.getConfiguration('langfuseManager');
        const baseUrl = config.get<string>('baseUrl')?.trim() || 'https://us.cloud.langfuse.com';

        if (!pk || !sk) {
            throw new Error("Chaves não configuradas");
        }
        
        return new LangfuseClient({ publicKey: pk, secretKey: sk, baseUrl });
    }

    // 1. Carrega os metadados (quais LABELS e VERSÕES existem)
    private async loadPromptMeta(promptName: string, initialSelection?: { value: string | number, kind: 'label' | 'version' }) {
        try {
            const client = await this.getClient();
            const dataList = await client.getPromptMeta(promptName);
            
            // LOG PARA DEBUG
            console.log(`[Langfuse] Meta for ${promptName}:`, JSON.stringify(dataList, null, 2));

            // Coletar labels e versões
            let labelsSet = new Set<string>();
            let versionsSet = new Set<number>();

            // Se initialSelection for uma versão numérica, já adiciona ao set para garantir que apareça
            if (initialSelection && initialSelection.kind === 'version' && typeof initialSelection.value === 'number') {
                versionsSet.add(initialSelection.value);
            }

            dataList.forEach((p:any) => {
                // A API pode retornar todas as versões se filtrarmos por nome.
                // Verifique se o nome bate (deveria, pelo filtro da API)
                if (p.name === promptName) {
                    if (Array.isArray(p.labels)) {
                        p.labels.forEach((l:string) => labelsSet.add(l));
                    }
                    // Tenta capturar versão. Pode vir como string ou number.
                    if (p.version !== undefined && p.version !== null) {
                        versionsSet.add(Number(p.version));
                    }
                }
            });
            
            // Se não temos nenhuma versão mas temos initialSelection (talvez carregado antes de carregar o meta),
            // ou se só temos labels, vamos tentar descobrir a versão atual carregando o conteúdo primeiro se necessário.
            // Mas aqui estamos no loadPromptMeta, que carrega a lista.
            
            // Se temos labels mas nenhuma versão (caso da API retornar só latest), vamos tentar pegar a versão da 'latest' ou 'production'
            // Isso requereria fazer um fetch extra, mas vamos usar o que temos.
            
            // Carrega o conteúdo da seleção inicial SE ainda não tivermos carregado (para descobrir o número da versão atual)
            if (!this._currentVersionData && this._optionsList.length === 0) {
                 // Pre-load content to get version number
                 let loadTarget = initialSelection || { value: 'production', kind: 'label' };
                 // ... (lógica complexa omitida para manter simples, vamos confiar no patch abaixo)
            }
            
            // PATCH: Se a API não retornou versões explicitamente na lista (comum se a API /prompts?name=X retornar só as tags),
            // precisamos "adivinhar" ou carregar uma versão para saber o número.
            // Vamos assumir que se o usuário clicou em algo, esse algo existe.
            
            // Se a seleção inicial for label, precisamos saber qual versão ela aponta para expandir o histórico.
            // Vamos carregar o conteúdo dessa label AGORA se ainda não tivermos.
            if (!this._currentVersionData) {
                // Tenta carregar o default (initial ou production)
                let target = initialSelection || { value: 'production', kind: 'label' };
                // Se initialSelection for undefined, tenta achar na lista de labels que acabamos de pegar
                if (!initialSelection && labelsSet.size > 0) {
                    if (labelsSet.has('production')) {
                        target = { value: 'production', kind: 'label' };
                    } else if (labelsSet.has('latest')) {
                        target = { value: 'latest', kind: 'label' };
                    } else {
                        target = { value: Array.from(labelsSet)[0], kind: 'label' };
                    }
                }
                
                // Carrega o conteúdo para popular _currentVersionData e descobrir o número da versão
                await this.loadOptionContent(promptName, target as any);
            }
            
            console.log(`[Langfuse] Labels found:`, Array.from(labelsSet));
            console.log(`[Langfuse] Versions found:`, Array.from(versionsSet));

            // Se a versão atual (que veio da seleção inicial ou default) não estiver na lista de versões capturadas,
            // adiciona-a e também tenta inferir o histórico até a versão 1.
            const currentVersion = this._currentVersionData?.version;
            if (typeof currentVersion === 'number') {
                if (!versionsSet.has(currentVersion)) {
                    versionsSet.add(currentVersion);
                }
                
                // Estratégia de Force Discovery com Verificação: Checa se versões anteriores existem na API
                const LOOKBACK_LIMIT = 100;
                const lowerBound = Math.max(1, currentVersion - LOOKBACK_LIMIT);
                
                for (let v = currentVersion - 1; v >= lowerBound; v--) {
                    if (!versionsSet.has(v)) {
                         try {
                             // Tenta buscar a versão para confirmar existência
                             await client.getPrompt(promptName, { version: v });
                             versionsSet.add(v);
                         } catch (e) {
                             // Ignora versão inexistente (404) ou erro de conexão
                             console.log(`[Langfuse] Versão ${v} de ${promptName} não confirmada:`, e);
                         }
                    }
                }
            }

            // Ordena Labels: production primeiro, depois latest, depois alfabético
            const labels = Array.from(labelsSet).sort((a, b) => {
                if (a === 'production') { return -1; }
                if (b === 'production') { return 1; }
                if (a === 'latest') { return -1; }
                if (b === 'latest') { return 1; }
                return a.localeCompare(b);
            });

            // Ordena Versões: da maior para a menor (mais recente primeiro)
            const versions = Array.from(versionsSet).sort((a, b) => b - a);

            // Monta a lista combinada para o dropdown
            this._optionsList = [];

            // Adiciona Labels primeiro
            labels.forEach(l => {
                this._optionsList.push({ label: `Label: ${l}`, value: l, kind: 'label' });
            });

            // Adiciona Versões depois
            versions.forEach(v => {
                this._optionsList.push({ label: `Versão ${v}`, value: v, kind: 'version' });
            });
            
            console.log(`[Langfuse] Final Options List:`, this._optionsList);

            // Fallback se não achar nada
            if (this._optionsList.length === 0) {
                this._optionsList.push({ label: 'latest', value: 'latest', kind: 'label' });
            }

            // Lógica de Seleção Inicial
            this._selectedOptionIndex = 0; // Default: primeiro item

            if (initialSelection) {
                // Se o usuário clicou em algo específico na árvore
                const foundIndex = this._optionsList.findIndex(o => o.kind === initialSelection.kind && o.value === initialSelection.value);
                if (foundIndex >= 0) {
                    this._selectedOptionIndex = foundIndex;
                }
            } else {
                // Tenta priorizar 'production'
                const prodIndex = this._optionsList.findIndex(o => o.kind === 'label' && o.value === 'production');
                if (prodIndex >= 0) {
                    this._selectedOptionIndex = prodIndex;
                } else {
                    // Senão, tenta a versão mais recente (que deve ser o primeiro item de versão se não houver labels, ou logo após labels)
                    // Mas vamos manter o índice 0 como fallback se não achar production.
                }
            }

            if (this._optionsList.length > 0) {
                await this.loadOptionContent(promptName, this._optionsList[this._selectedOptionIndex]);
            } else {
                if (this._view) {
                    this._view.webview.html = "<html><body>Sem versões disponíveis.</body></html>";
                }
            }

        } catch (error) {
            this.showError(error);
        }
    }

    // 2. Carrega o conteúdo de uma Opção específica (Label ou Versão)
    private async loadOptionContent(promptName: string, option: { label: string, value: string | number, kind: 'label' | 'version' }) {
        try {
            const client = await this.getClient();
            
            let prompt: PromptObject;
            
            // Chama a API de acordo com o tipo
            if (option.kind === 'version') {
                prompt = await client.getPrompt(promptName, { version: option.value as number });
            } else {
                prompt = await client.getPrompt(promptName, { label: option.value as string });
            }

            this._currentVersionData = prompt;
            
            if (this._view) {
                this._view.webview.html = this._getHtmlForWebview(false);
            }

        } catch (error) {
            this.showError(error);
        }
    }

    private async switchOption(index: number) {
        // Validação de índice e estado
        if (index < 0 || index >= this._optionsList.length) {
            console.error(`Índice inválido em switchOption: ${index}`);
            return;
        }
        if (!this._currentPromptName) {
            console.error('Nome do prompt não definido em switchOption');
            return;
        }

        this._selectedOptionIndex = index;
        const option = this._optionsList[index];
        if (this._view) {
            this._view.webview.postMessage({ command: 'loading' }); 
        }
        await this.loadOptionContent(this._currentPromptName, option);
    }

    private showError(error: any) {
        const message = error instanceof Error ? error.message : String(error);
        if (this._view) {
            this._view.webview.html = `<html><body style="padding:10px; color:red;">Erro: ${this.escapeHtml(message)}</body></html>`;
        }
    }

    private _getHtmlForWebview(loading: boolean) {
        if (!this._currentPromptName) {
            return `<html><body style="padding:10px; font-family:var(--vscode-font-family); color:var(--vscode-descriptionForeground);">Selecione um prompt para ver os detalhes.</body></html>`;
        }

        if (loading) {
            return `<html><body style="padding:10px; font-family:var(--vscode-font-family);">Carregando ${this._currentPromptName}...</body></html>`;
        }

        if (!this._currentVersionData) {
            return `<html><body>Nenhum dado carregado.</body></html>`;
        }

        // Gera o HTML do Dropdown com Labels e Versões
        const optionsHtml = this._optionsList.map((opt, idx) => {
            const isSelected = idx === this._selectedOptionIndex ? 'selected' : '';
            return `<option value="${idx}" ${isSelected}>${opt.label}</option>`;
        }).join('');

        // Badge da label/versão atual
        const currentVersionNum = this._currentVersionData.version ? `v${this._currentVersionData.version}` : '';
        const currentOption = this._optionsList[this._selectedOptionIndex];
        
        let badgeClass = 'gray';
        // Destaque verde para produção
        if (currentOption.kind === 'label' && currentOption.value === 'production') {
            badgeClass = 'prod';
        }

        // Renderiza o conteúdo do prompt
        let contentDisplay = '';
        const rawPrompt = this._currentVersionData.prompt;

        if (Array.isArray(rawPrompt)) {
            // Chat prompt
            contentDisplay = rawPrompt.map((msg: any) => `
                <div class="message ${msg.role}">
                    <div class="role">${(msg.role || 'user').toUpperCase()}</div>
                    <pre>${this.escapeHtml(msg.content || '')}</pre>
                </div>
            `).join('');
        } else if (typeof rawPrompt === 'string') {
            // Text prompt
            contentDisplay = `<pre class="text-prompt">${this.escapeHtml(rawPrompt)}</pre>`;
        } else {
            // Fallback JSON
            const fallback = JSON.stringify(this._currentVersionData, null, 2);
            contentDisplay = `<pre class="text-prompt">${this.escapeHtml(fallback)}</pre>`;
        }

        return `<!DOCTYPE html>
        <html lang="pt-BR">
        <head>
            <meta charset="UTF-8">
            <style>
                body {
                    padding: 0;
                    margin: 0;
                    color: var(--vscode-editor-foreground);
                    background-color: var(--vscode-editor-background);
                    font-family: var(--vscode-font-family);
                    font-size: var(--vscode-editor-font-size);
                }
                .header {
                    padding: 10px;
                    border-bottom: 1px solid var(--vscode-widget-border);
                    background: var(--vscode-sideBarSectionHeader-background);
                    position: sticky;
                    top: 0;
                    z-index: 10;
                }
                select {
                    width: 100%;
                    background: var(--vscode-dropdown-background);
                    color: var(--vscode-dropdown-foreground);
                    border: 1px solid var(--vscode-dropdown-border);
                    padding: 4px;
                    margin-top: 5px;
                }
                .content {
                    padding: 10px;
                }
                .message {
                    margin-bottom: 15px;
                    border: 1px solid var(--vscode-widget-border);
                    border-radius: 4px;
                    background-color: #000000;
                }
                .message pre {
                    color: #cccccc;
                }
                .role {
                    background: var(--vscode-badge-background);
                    color: var(--vscode-badge-foreground);
                    padding: 2px 6px;
                    font-size: 0.8em;
                    font-weight: bold;
                }
                pre {
                    margin: 0;
                    padding: 10px;
                    white-space: pre-wrap;
                    overflow-x: auto;
                    font-family: var(--vscode-editor-font-family);
                }
                .text-prompt {
                    border: 1px solid var(--vscode-widget-border);
                    border-radius: 4px;
                    padding: 10px;
                    background-color: #000000;
                    color: #cccccc;
                }
                .label-badge {
                    background: var(--vscode-badge-background);
                    color: var(--vscode-badge-foreground);
                    padding: 2px 6px;
                    border-radius: 3px;
                    font-size: 0.8em;
                    margin-left: 5px;
                    display: inline-block;
                }
                .label-badge.prod {
                    background: #1f883d; 
                    color: #ffffff;
                }
                .meta {
                    margin-top: 10px;
                    font-size: 0.8em;
                    opacity: 0.7;
                    border-top: 1px solid var(--vscode-widget-border);
                    padding-top: 10px;
                }
            </style>
        </head>
        <body>
            <div class="header">
                <div style="margin-bottom: 5px;">
                    <strong>${this.escapeHtml(this._currentPromptName || '')}</strong>
                    <span class="label-badge ${badgeClass}">${currentOption.label}</span>
                    ${currentOption.kind === 'label' ? `<span style="opacity:0.6; font-size:0.8em; margin-left:5px;">(${currentVersionNum})</span>` : ''}
                </div>
                <select id="optionSelector">
                    ${optionsHtml}
                </select>
            </div>

            <div class="content">
                ${contentDisplay}
                <div class="meta">
                    <div>Tipo: ${this._currentVersionData.type || 'unknown'}</div>
                    <div>Config: ${JSON.stringify(this._currentVersionData.config || {})}</div>
                </div>
            </div>

            <script>
                const vscode = acquireVsCodeApi();
                const selector = document.getElementById('optionSelector');
                
                if (selector) {
                    selector.addEventListener('change', () => {
                        console.log('Switching to option index:', selector.value);
                        vscode.postMessage({
                            command: 'switchOption',
                            index: parseInt(selector.value)
                        });
                    });
                }
                
                window.addEventListener('message', event => {
                    const message = event.data;
                    if (message.command === 'loading') {
                        const content = document.querySelector('.content');
                        if (content) content.style.opacity = '0.5';
                    }
                });
            </script>
        </body>
        </html>`;
    }

    private escapeHtml(text: string): string {
        if (typeof text !== 'string') {
            return JSON.stringify(text, null, 2);
        }
        return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
}
