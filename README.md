# Langfuse Manager (Unofficial)

Extensão não oficial para visualizar e gerenciar prompts do Langfuse diretamente no VS Code.

## Features

- 📂 **Listagem de Prompts**: Navegue por seus prompts organizados por pastas.
- 🏷️ **Filtragem por Labels**: Visualize versões de `production`, `latest` ou qualquer label personalizada.
- ⏱️ **Histórico de Versões**: Acesse todas as versões numéricas (v1, v2, v3...) de um prompt.
- 📝 **Visualização Rica**: Suporte para prompts de Texto e Chat, com highlight de sintaxe e variáveis.

## Configuração

As credenciais (Public Key e Secret Key) são armazenadas de forma criptografada utilizando o **VS Code Secret Storage**. Isso garante que suas chaves não fiquem expostas em arquivos de configuração de texto plano (`settings.json`).

## Extension Settings

### Endpoint (Opcional)
Se você usa o Langfuse hospedado na Europa ou Self-Hosted, altere a URL base nas configurações do VS Code (`Ctrl + ,`):
- Busque por `langfuseManager.baseUrl`.
- Padrão: `https://us.cloud.langfuse.com` (US).

## Known Issues

- No momento, a extensão é **apenas leitura**. Edição de prompts ainda não é suportada.

## Release Notes

### 0.0.1
- Lançamento inicial.
- Visualização de prompts por labels e versões.
- Suporte a Langfuse Cloud e Self-Hosted.
