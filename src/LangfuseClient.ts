import * as vscode from 'vscode';

interface LangfuseConfig {
    publicKey: string;
    secretKey: string;
    baseUrl?: string;
}

export interface PromptObject {
    name: string;
    version: number;
    prompt: string | any[]; // Pode ser string (texto) ou array (chat)
    type: string;
    config: any;
    labels: string[];
    tags: string[];
}

export class LangfuseClient {
    private baseUrl: string;
    private authHeader: string;

    constructor(config: LangfuseConfig) {
        this.baseUrl = config.baseUrl?.replace(/\/$/, '') || 'https://us.cloud.langfuse.com';
        this.authHeader = 'Basic ' + Buffer.from(`${config.publicKey}:${config.secretKey}`).toString('base64');
    }

    /**
     * Busca um prompt pelo nome, com opção de label ou versão.
     * Equivalente a langfuse.get_prompt(name, label=...)
     */
    async getPrompt(name: string, options?: { label?: string, version?: number }): Promise<PromptObject> {
        const { label, version } = options || {};
        
        // Constrói a URL base
        // Rota: GET /api/public/v2/prompts/{name}
        let url = `${this.baseUrl}/api/public/v2/prompts/${encodeURIComponent(name)}`;
        
        // Adiciona query params
        const params = new URLSearchParams();
        
        if (version !== undefined && version !== null) {
            params.append('version', version.toString());
        } else if (label && label !== 'latest') {
            // Se tiver label (e não for 'latest' explícito, embora a API aceite), manda
            params.append('label', label);
        }

        const queryString = params.toString();
        if (queryString) {
            url += `?${queryString}`;
        }

        try {
            const response = await fetch(url, {
                headers: {
                    'Authorization': this.authHeader
                }
            });

            if (!response.ok) {
                // Tratamento básico de erro
                if (response.status === 404) {
                    throw new Error(`Prompt '${name}' não encontrado (Label: ${label || 'latest'}).`);
                }
                throw new Error(`Erro API Langfuse (${response.status}): ${response.statusText}`);
            }

            const json: any = await response.json();
            
            // A API v2 retorna o objeto direto ou dentro de 'data' dependendo do endpoint exato.
            // Para /prompts/{name}, geralmente é o objeto direto.
            // Mas por segurança verificamos.
            return (json.data || json) as PromptObject;

        } catch (error: any) {
            throw new Error(`Falha ao buscar prompt: ${error.message}`);
        }
    }

    /**
     * Busca apenas os metadados (para listar versões/labels)
     * Rota: GET /api/public/v2/prompts?name=...
     */
    async getPromptMeta(name: string): Promise<PromptObject[]> {
         // Adiciona limit alto para tentar pegar todo histórico
         const url = `${this.baseUrl}/api/public/v2/prompts?name=${encodeURIComponent(name)}&limit=100`;
         const response = await fetch(url, {
             headers: { 'Authorization': this.authHeader }
         });
         
         if (!response.ok) {
             throw new Error(response.statusText);
         }
         
         const json: any = await response.json();
         const data = json.data || [];
         return Array.isArray(data) ? data : [data];
    }
}
