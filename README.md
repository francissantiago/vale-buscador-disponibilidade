# Vale Trem — Buscador de Disponibilidade por Data

Userscript para **Tampermonkey** que adiciona um painel flutuante diretamente em `https://tremdepassageiros.vale.com`, permitindo consultar a disponibilidade de assentos ao longo de um intervalo de datas sem precisar buscar dia por dia.

> **Versão atual:** `1.3.0`  
> **Arquivo principal:** [`vale-buscador-disponibilidade.user.js`](./vale-buscador-disponibilidade.user.js)

---

## Funcionalidades

- **Integrado ao próprio site:** botão flutuante **Buscar datas** no canto inferior direito, sem problemas de CORS.
- **Estilos compatíveis com a CSP da Vale:** CSS injetado via `GM_addStyle` com prefixo `.vb-*` para evitar conflitos com o layout original.
- **Token automático ou manual:**
  - Captura passivamente o `Authorization: Bearer ...` emitido pela própria sessão do site (mantido **somente em memória**).
  - Permite colar um token manualmente.
  - Decodifica o campo `exp` do JWT localmente para exibir status e contagem regressiva de expiração.
- **Estações prontas para uso:** as 30 estações da **EFVM** já vêm embutidas (pré-selecionadas em **Governador Valadares → Belo Horizonte**), com atualização automática pela API e suporte à **EFC**.
- **Quantidades independentes para Ida e Volta:** defina, por exemplo, `1` passagem na **Ida** e `3` na **Volta**. Dias com assentos insuficientes para o sentido são sinalizados automaticamente.
- **Filtro multi-seleção de classes:** marque ou desmarque **Executivo (`EX`)**, **Econômico (`EC`)** e **Cadeirante (`CD`)** tanto antes quanto depois da busca — o calendário, os totais e o filtro **Ocultar esgotados** recalculam na hora.
- **Duas visualizações:**
  - **Calendário (heatmap):** indica disponibilidade geral por cor e exibe badges coloridos por classe em cada dia (`EX` azul, `EC` verde, `CD` roxo), além de ícones de viagem diurna (☀) e noturna (🌙). Clique em qualquer dia para ver o detalhamento por carro.
  - **Tabela:** visão consolidada com colunas `Executivo`, `Econômico`, `Cadeirante` e `Total`. Clique em uma linha para expandir os carros.
- **Filtros extras:** período (`Todos`, `Diurna`, `Noturna`), `Só fins de semana`, `Ocultar esgotados` e botão **Exportar CSV**.
- **Varredura segura:** concorrência limitada a **2 requisições por vez**, pequenos atrasos entre chamadas, barra de progresso e botão **Cancelar**.

---

## Instalação

1. Instale a extensão **Tampermonkey** no navegador (Chrome, Edge, Firefox ou Brave).
2. Abra o painel do Tampermonkey e clique em **Criar novo script**.
3. Apague o conteúdo padrão (`Ctrl+A` → `Delete`).
4. Cole todo o conteúdo de [`vale-buscador-disponibilidade.user.js`](./vale-buscador-disponibilidade.user.js) e salve (`Ctrl+S`).
5. Acesse `https://tremdepassageiros.vale.com` e recarregue a página (`F5`).

### Atualizando para uma nova versão

Ao atualizar o script no Tampermonkey, sempre apague todo o conteúdo antigo (`Ctrl+A` → `Delete`) antes de colar o novo arquivo e salvar (`Ctrl+S`), evitando misturar trechos de versões anteriores.

---

## Como usar

1. Faça login normalmente no site da Vale.
2. Clique no botão **Buscar datas** no canto inferior direito.
3. Se o indicador no topo ainda mostrar **Sem token**, faça uma pesquisa rápida no próprio site (para captura automática) ou cole o token JWT manualmente no campo.
4. Escolha a **Ferrovia**, **Origem**, **Destino**, **Sentido**, intervalo **De / Até**, **Tipo de passagem** e as quantidades de **Passagens (Ida)** e **Passagens (Volta)**.
5. Clique em **Buscar disponibilidade**.
6. Use os checkboxes de **Classes exibidas**, o filtro de **Período**, **Só fins de semana** ou **Ocultar esgotados** para refinar o resultado em tempo real.
7. Alterne entre **Calendário** e **Tabela**, clique em um dia/viagem para ver os carros e use **Exportar CSV** se quiser salvar os dados.

---

## Endpoints utilizados

Todas as requisições para `https://tremdepassageiros.vale.com/api/pv` enviam os headers obrigatórios:

- `Authorization: Bearer <token>`
- `x-origem-requisicao: vendas`
- `x-sigla-normativa: EFVM` *(ou `EFC`)*

| Método | Endpoint | Uso |
| --- | --- | --- |
| `GET` | `/estacao/estrada-ferro/{id}` | Lista estações da ferrovia (`2` = EFVM, `1` = EFC) |
| `POST` | `/viagens/datas` | Retorna os dias com viagem programada para o trecho |
| `POST` | `/viagens/buscar-viagens-disponiveis` | Retorna viagens diurnas e noturnas de uma data (omitindo `periodo`) |
| `POST` | `/assentos/carros-ocupados` | Retorna `assentosDisponiveis` e `totalAssentos` por carro e classe |

---

## Segurança e privacidade

- O token JWT **nunca** é salvo em `localStorage`, `sessionStorage`, cookies ou servidores externos — ele existe apenas em memória durante a aba aberta.
- Não compartilhe tokens reais em capturas de tela ou repositórios, pois o payload contém dados pessoais da conta e tem validade curta (cerca de 1 hora).
- O script respeita a sessão do usuário e limita a concorrência para evitar sobrecarga na API.

---

## Estrutura do projeto

```text
vale-buscador/
├── vale-buscador-disponibilidade.user.js   # Userscript completo (Tampermonkey)
└── README.md                               # Documentação do projeto
```
