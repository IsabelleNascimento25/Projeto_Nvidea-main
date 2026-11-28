// ============================================================
// 1. CONFIGURAÇÃO
// ============================================================

// Endereços das duas fontes de dados
const API_OPEN = "https://opengpubenchmarks.com/api/v1";
const API_JOGOS = "https://raw.githubusercontent.com/emilioagustin83/pc-game-fps-dataset/main/data/games.csv";

// Limites da lista exibida no site
const MAX_JOGOS = 10;
const MAX_PLACAS = 15; // entre 10 e 20

// Placas que têm uma coluna de FPS no CSV (API 2)
// nome: texto exibido | coluna: coluna do CSV | modelo: usado para comparar nomes
const placasCSV = [
    { nome: "GTX 1650", coluna: "fps_1080p_high_gtx_1650", modelo: "gtx1650" },
    { nome: "GTX 1660 Super", coluna: "fps_1080p_high_gtx_1660_super", modelo: "gtx1660super" },
    { nome: "RTX 3060", coluna: "fps_1080p_high_rtx_3060", modelo: "rtx3060" },
    { nome: "RTX 4060", coluna: "fps_1080p_high_rtx_4060", modelo: "rtx4060" },
    { nome: "RTX 4070", coluna: "fps_1080p_high_rtx_4070", modelo: "rtx4070" },
    { nome: "RTX 4090", coluna: "fps_1080p_high_rtx_4090", modelo: "rtx4090" },
    { nome: "RTX 5060", coluna: "fps_1080p_high_rtx_5060", modelo: "rtx5060" },
    { nome: "RTX 5070", coluna: "fps_1080p_high_rtx_5070", modelo: "rtx5070" }
];

// RTX 2080 Ti: só tem benchmarks na API 1 (não existe no CSV)
const placaZotac = {
    nome: "ZOTAC GAMING GeForce RTX 2080 Ti Blower",
    modelo: "rtx2080ti"
};


// ============================================================
// 2. ESTADO (dados carregados e listas finais)
// ============================================================

let jogos = [];              // linhas do CSV (API 2)
let registros = [];          // benchmarks da API 1
let catalogoOpen = [];       // catálogo de jogos da API 1
let jogosDisponiveis = [];   // jogos que aparecem no site (até 10)
let placasDisponiveis = [];  // placas que aparecem no site (até 15)

// Favoritos ficam salvos no navegador
let favoritos = JSON.parse(localStorage.getItem("favoritosNvidia")) || [];


// ============================================================
// 3. FUNÇÕES UTILITÁRIAS
// ============================================================

// Atalho para buscar elementos pelo id
const $ = id => document.getElementById(id);

// Deixa o texto comparável: sem acento, minúsculo, só letras e números
function normalizar(texto) {
    return String(texto || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

// Troca caracteres especiais por códigos HTML (segurança)
function escapar(texto) {
    return String(texto ?? "").replace(/[&<>"']/g, letra => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[letra]);
}

// Transforma um valor em texto seguro para usar dentro de onclick="..."
function argumentoJS(valor) {
    return JSON.stringify(String(valor ?? ""));
}

// Escreve uma mensagem na tela (e marca como erro, se for o caso)
function mostrarMensagem(id, mensagem, erro = false) {
    const elemento = $(id);

    if (!elemento) return;

    elemento.textContent = mensagem;
    elemento.classList.toggle("erro", erro);
}


// ============================================================
// 4. LEITURA DE DADOS EXTERNOS
// ============================================================

// Baixa e converte um JSON
async function buscarJSON(url) {
    const resposta = await fetch(url);

    if (!resposta.ok) {
        throw new Error("Erro ao carregar JSON: " + url);
    }

    return resposta.json();
}

// Baixa um arquivo como texto (usado para o CSV)
async function buscarCSV(url) {
    const resposta = await fetch(url);

    if (!resposta.ok) {
        throw new Error("Erro ao carregar CSV.");
    }

    return resposta.text();
}

// Converte o texto do CSV em uma lista de objetos
// Respeita vírgulas que estão dentro de aspas
function lerCSV(texto) {
    const linhas = [];
    let linha = [];
    let campo = "";
    let aspas = false; // true quando estamos dentro de aspas

    for (let i = 0; i < texto.length; i++) {
        const caractere = texto[i];

        if (caractere === '"' && texto[i + 1] === '"' && aspas) {
            // Aspas duplas dentro de aspas = uma aspa literal
            campo += '"';
            i++;
        } else if (caractere === '"') {
            aspas = !aspas; // abre/fecha aspas
        } else if (caractere === "," && !aspas) {
            // Fim de um campo
            linha.push(campo);
            campo = "";
        } else if ((caractere === "\n" || caractere === "\r") && !aspas) {
            // Fim de uma linha
            if (caractere === "\r" && texto[i + 1] === "\n") i++;

            linha.push(campo);

            if (linha.some(valor => valor.trim() !== "")) {
                linhas.push(linha);
            }

            linha = [];
            campo = "";
        } else {
            campo += caractere;
        }
    }

    // Última linha (caso o arquivo não termine com quebra de linha)
    linha.push(campo);

    if (linha.some(valor => valor.trim() !== "")) {
        linhas.push(linha);
    }

    // Primeira linha = nomes das colunas
    const cabecalho = linhas.shift() || [];

    // Cada linha vira um objeto { coluna: valor }
    return linhas.map(valores => {
        const objeto = {};

        cabecalho.forEach((nome, indice) => {
            objeto[nome.trim()] = (valores[indice] || "").trim();
        });

        return objeto;
    });
}


// ============================================================
// 5. LEITURA DE BENCHMARKS (API 1)
// ============================================================

// Pega um campo do registro, direto ou dentro de "metrics"
function obterDadosRegistro(item, campo) {
    return item[campo] ?? item.metrics?.[campo];
}

// Retorna o FPS médio como número, ou null se for inválido
function obterFPSBenchmark(registro) {
    if (!registro) return null;

    const valor = obterDadosRegistro(registro, "avg_fps");
    const fps = Number(valor);

    return Number.isFinite(fps) && fps > 0 ? fps : null;
}


// ============================================================
// 6. CORRESPONDÊNCIA DE JOGOS E PLACAS
// ============================================================

// Diz se dois nomes se referem ao mesmo jogo
function jogoCorresponde(nome1, nome2) {
    const a = normalizar(nome1);
    const b = normalizar(nome2);

    if (!a || !b) return false;

    if (a === b) return true;

    // Variações de nome do mesmo jogo
    if (a.includes("cyberpunk2077") && b.includes("cyberpunk2077")) return true;
    if (a.includes("blackmythwukong") && b.includes("blackmythwukong")) return true;
    if (a.includes("helldivers2") && b.includes("helldivers2")) return true;

    return false;
}

// Quantas placas do CSV têm FPS para esse jogo
function contarFPSCSV(jogo) {
    return placasCSV.filter(placa => {
        const fps = Number(jogo[placa.coluna]);
        return Number.isFinite(fps) && fps > 0;
    }).length;
}

// Acha a linha do CSV de um jogo
function encontrarJogoCSV(nome) {
    return jogos.find(item => jogoCorresponde(item.name, nome));
}

// É a ZOTAC RTX 2080 Ti?
function ehZotac(nomeRegistro) {
    const nome = normalizar(nomeRegistro);

    return nome.includes("zotac") && nome.includes(placaZotac.modelo);
}

// Compara o nome de um registro com o modelo de uma placa do CSV.
// Evita confundir RTX 4060 com RTX 4060 Ti, Super etc.
function modeloCSVCorresponde(nomeRegistro, modelo) {
    const nome = normalizar(nomeRegistro);
    const posicao = nome.indexOf(modelo);

    if (posicao < 0) return false;

    // O que vem depois do modelo não pode ser "ti", "super" ou "d"
    const resto = nome.slice(posicao + modelo.length);

    return !/^(ti|super|d)/.test(resto);
}

// Diz se o nome de um registro pertence à placa escolhida
function placaCorresponde(nomeRegistro, placaEscolhida) {
    const placa = placasDisponiveis.find(item => item.nome === placaEscolhida);

    if (!placa) return false;

    if (placa.origem === "zotac") return ehZotac(nomeRegistro);

    if (placa.origem === "csv") {
        return modeloCSVCorresponde(nomeRegistro, placa.modelo);
    }

    // Placas extras da API 1: nome idêntico
    return normalizar(nomeRegistro) === placa.modelo;
}

// Procura, entre as placas liberadas, a que corresponde ao registro
function encontrarPlacaDisponivel(nomeRegistro) {
    return placasDisponiveis.find(placa =>
        placaCorresponde(nomeRegistro, placa.nome)
    );
}


// ============================================================
// 7. MONTAGEM DAS LISTAS (JOGOS E PLACAS)
// ============================================================

// Junta jogos das duas APIs, limitado a MAX_JOGOS.
// Primeiro os da API 1, depois os do CSV com mais FPS disponível.
function montarJogosDisponiveis() {
    jogosDisponiveis = [];

    // Adiciona um jogo se ainda houver espaço e ele não for repetido
    function adicionarJogo(nome) {
        if (!nome) return;
        if (jogosDisponiveis.length >= MAX_JOGOS) return;

        const jaExiste = jogosDisponiveis.some(existente =>
            jogoCorresponde(existente, nome)
        );

        if (!jaExiste) jogosDisponiveis.push(nome);
    }

    // API 1 (catálogo e benchmarks)
    catalogoOpen.forEach(item => {
        if (item.type === "game") adicionarJogo(item.name);
    });

    registros.forEach(item => adicionarJogo(item.game));

    // API 2 (CSV): jogos com FPS em mais placas primeiro
    [...jogos]
        .filter(item => contarFPSCSV(item) > 0)
        .sort((a, b) => contarFPSCSV(b) - contarFPSCSV(a))
        .forEach(item => adicionarJogo(item.name));

    jogosDisponiveis.sort((a, b) => a.localeCompare(b));

    console.log("Jogos disponíveis:", jogosDisponiveis);
}

// Monta a lista de placas, limitada a MAX_PLACAS.
// CSV + ZOTAC RTX 2080 Ti + placas da API 1 com mais benchmarks.
function montarPlacasDisponiveis() {
    // 1) Placas do CSV
    placasDisponiveis = placasCSV.map(placa => ({
        nome: placa.nome,
        modelo: placa.modelo,
        coluna: placa.coluna,
        origem: "csv"
    }));

    // 2) ZOTAC, só se existir benchmark dela
    const existeZotac = registros.some(item => ehZotac(item.gpu_name));

    if (existeZotac) {
        placasDisponiveis.push({
            nome: placaZotac.nome,
            modelo: placaZotac.modelo,
            coluna: null,
            origem: "zotac"
        });
    }

    // 3) Extras da API 1: conta benchmarks por placa
    //    (somente dos jogos que estão na lista)
    const contagem = new Map();

    registros.forEach(item => {
        const nome = item.gpu_name;

        if (!nome) return;

        const jogoValido = jogosDisponiveis.some(jogo =>
            jogoCorresponde(jogo, item.game)
        );

        if (!jogoValido) return;

        contagem.set(nome, (contagem.get(nome) || 0) + 1);
    });

    // Placas com mais benchmarks primeiro
    const extras = [...contagem.entries()]
        .sort((a, b) => b[1] - a[1])
        .map(([nome]) => nome);

    extras.forEach(nome => {
        if (placasDisponiveis.length >= MAX_PLACAS) return;

        if (ehZotac(nome)) return;

        // Pula placas que já estão na lista do CSV
        const jaEhDoCSV = placasCSV.some(placa =>
            modeloCSVCorresponde(nome, placa.modelo)
        );

        if (jaEhDoCSV) return;

        const modelo = normalizar(nome);

        if (placasDisponiveis.some(placa => placa.modelo === modelo)) return;

        placasDisponiveis.push({ nome, modelo, coluna: null, origem: "api1" });
    });

    console.log(
        "Placas disponíveis:",
        placasDisponiveis.map(placa => placa.nome)
    );
}


// ============================================================
// 8. PREENCHIMENTO DOS SELETORES
// ============================================================

function carregarSeletores() {
    const seletorGpu = $("seletorGpu");
    const seletorJogo = $("seletorJogoGpu");
    const datalist = $("listaDezJogos");

    // Placas (em ordem alfabética)
    seletorGpu.innerHTML = '<option value="">Selecione uma placa</option>';

    [...placasDisponiveis]
        .sort((a, b) => a.nome.localeCompare(b.nome))
        .forEach(placa => {
            const opcao = document.createElement("option");
            opcao.value = placa.nome;
            opcao.textContent = placa.nome;
            seletorGpu.appendChild(opcao);
        });

    // Jogos: seletor e sugestões do campo de busca
    seletorJogo.innerHTML = '<option value="">Todos os jogos</option>';
    datalist.innerHTML = "";

    jogosDisponiveis.forEach(nome => {
        const opcao = document.createElement("option");
        opcao.value = nome;
        opcao.textContent = nome;
        seletorJogo.appendChild(opcao);

        const sugestao = document.createElement("option");
        sugestao.value = nome;
        datalist.appendChild(sugestao);
    });

    $("totalGpu").textContent = jogosDisponiveis.length + " jogos disponíveis";
}


// ============================================================
// 9. BUSCA DE FPS
// ============================================================

// Benchmark real (API 1): escolhe o de maior FPS
function buscarBenchmark(jogo, placa, resolucao, qualidade) {
    return registros
        .filter(item =>
            item.game_type === "game" &&
            jogoCorresponde(item.game, jogo) &&
            placaCorresponde(item.gpu_name, placa) &&
            obterDadosRegistro(item, "resolution") === resolucao &&
            normalizar(obterDadosRegistro(item, "graphics_preset")) ===
                normalizar(qualidade)
        )
        .sort((a, b) =>
            (obterFPSBenchmark(b) || 0) - (obterFPSBenchmark(a) || 0)
        )[0];
}

// Estimativa do CSV (API 2): ignora resolução e qualidade escolhidas,
// pois o CSV só tem a referência 1080p High.
function buscarEstimativa(jogo, placa) {
    const placaInfo = placasCSV.find(item => item.nome === placa);

    if (!placaInfo) return null;

    const registro = encontrarJogoCSV(jogo);

    if (!registro) return null;

    const fps = Number(registro[placaInfo.coluna]);

    return Number.isFinite(fps) && fps > 0 ? fps : null;
}


// ============================================================
// 10. CARTÃO DE RESULTADO
// ============================================================

function criarCartao(nome, fps, tipo, detalhes, link = "") {
    // O id identifica o resultado nos favoritos
    const id = normalizar(nome + tipo + detalhes);
    const salvo = favoritos.some(item => item.id === id);

    return `
        <article class="cartao-hardware">
            <span class="tipo-hardware">${escapar(tipo)}</span>
            <h3>${escapar(nome)}</h3>
            <p class="descricao-hardware">${escapar(detalhes)}</p>

            <div class="resultado-fps">
                <span class="fps-grande">
                    ${fps === null ? "N/D" : fps.toFixed(1) + " FPS"}
                </span>
            </div>

            ${link ? `
                <a class="link-fonte" href="${escapar(link)}"
                   target="_blank" rel="noopener">
                    Ver fonte
                </a>
            ` : ""}

            <button class="botao-favorito ${salvo ? "salvo" : ""}"
                type="button"
                onclick='alternarFavorito(
                    ${argumentoJS(id)},
                    ${argumentoJS(nome)},
                    ${argumentoJS(tipo)},
                    ${argumentoJS(fps === null ? "" : fps)}
                )'>
                ${salvo ? "♥ Salvo" : "♡ Favoritar"}
            </button>
        </article>
    `;
}


// ============================================================
// 11. PESQUISA POR PLACA
// ============================================================

function pesquisarPorPlaca() {
    // Lê os filtros escolhidos na tela
    const placa = $("seletorGpu").value;
    const jogoSelecionado = $("seletorJogoGpu").value;
    const resolucao = $("resGpu").value;
    const qualidade = $("qualGpu").value;

    const lista = $("listaGpu");
    lista.innerHTML = "";

    if (!placa) {
        mostrarMensagem("msgGpu", "Selecione uma placa NVIDIA.", true);
        return;
    }

    // Um jogo específico ou todos
    const nomesJogos = jogoSelecionado ? [jogoSelecionado] : jogosDisponiveis;

    let quantidade = 0;

    nomesJogos.forEach(nomeJogo => {
        // 1) Tenta benchmark real (API 1)
        const benchmark = buscarBenchmark(nomeJogo, placa, resolucao, qualidade);

        if (benchmark) {
            const fps = obterFPSBenchmark(benchmark);

            if (fps !== null) {
                const upscaling =
                    obterDadosRegistro(benchmark, "upscaling") || "Não informado";

                lista.innerHTML += criarCartao(
                    nomeJogo,
                    fps,
                    "Benchmark publicado",
                    placa + " · " + resolucao + " · " + qualidade + " · " + upscaling,
                    benchmark.url || ""
                );

                quantidade++;
                return; // vai para o próximo jogo
            }
        }

        // 2) Se não houver, usa a estimativa do CSV (API 2)
        const estimativa = buscarEstimativa(nomeJogo, placa);

        if (estimativa !== null) {
            const jogoCSV = encontrarJogoCSV(nomeJogo);

            lista.innerHTML += criarCartao(
                nomeJogo,
                estimativa,
                "FPS estimado",
                placa + " · referência 1080p · High",
                jogoCSV?.page_url || ""
            );

            quantidade++;
        }
    });

    if (quantidade === 0) {
        lista.innerHTML = `
            <p class="estado-vazio">
                Não encontramos FPS para essa combinação.
            </p>
        `;
    }

    mostrarMensagem("msgGpu", quantidade + " resultado(s) encontrado(s).");
    $("totalGpu").textContent = quantidade + " resultados";

    $("resumoGpu").innerHTML = `
        <div class="descricao-hardware">
            <strong>${escapar(placa)}</strong>
            <p>Resolução: ${escapar(resolucao)}</p>
            <p>Qualidade: ${escapar(qualidade)}</p>
        </div>
    `;
}


// ============================================================
// 12. PESQUISA POR JOGO
// ============================================================

function pesquisarPorJogo() {
    const nomeJogo = $("campoJogo").value.trim();
    const resolucao = $("resJogo").value;
    const qualidade = $("qualJogo").value;

    const lista = $("listaJogo");
    lista.innerHTML = "";

    if (nomeJogo.length < 2) {
        mostrarMensagem("msgJogo", "Digite pelo menos 2 caracteres.", true);
        return;
    }

    // O jogo digitado precisa estar na lista liberada
    const jogoEscolhido = jogosDisponiveis.find(nome =>
        jogoCorresponde(nome, nomeJogo)
    );

    if (!jogoEscolhido) {
        lista.innerHTML = `
            <p class="estado-vazio">
                Esse jogo não está disponível.
                Escolha uma das sugestões.
            </p>
        `;

        mostrarMensagem("msgJogo", "Jogo não disponível.", true);
        $("totalJogo").textContent = "0 resultados";
        return;
    }

    // Guarda as placas já exibidas (evita repetir)
    const placasEncontradas = new Set();

    // 1) Benchmarks da API 1 (somente placas liberadas)
    registros.forEach(item => {
        if (
            item.game_type !== "game" ||
            !jogoCorresponde(item.game, jogoEscolhido) ||
            normalizar(item.gpu_vendor) !== "nvidia" ||
            obterDadosRegistro(item, "resolution") !== resolucao ||
            normalizar(obterDadosRegistro(item, "graphics_preset")) !==
                normalizar(qualidade)
        ) {
            return;
        }

        const placa = encontrarPlacaDisponivel(item.gpu_name);

        if (!placa) return;

        const fps = obterFPSBenchmark(item);

        if (fps === null) return;

        const identificador = normalizar(placa.nome);

        if (placasEncontradas.has(identificador)) return;

        lista.innerHTML += criarCartao(
            item.gpu_name,
            fps,
            "Benchmark publicado",
            resolucao + " · " + qualidade + " · " +
            (obterDadosRegistro(item, "upscaling") || "Não informado"),
            item.url || ""
        );

        placasEncontradas.add(identificador);
    });

    // 2) Estimativas da API 2 (ignoram resolução e qualidade)
    const jogoCSV = encontrarJogoCSV(jogoEscolhido);

    if (jogoCSV) {
        placasCSV.forEach(placa => {
            const fps = Number(jogoCSV[placa.coluna]);

            if (!Number.isFinite(fps) || fps <= 0) return;

            const identificador = normalizar(placa.nome);

            if (placasEncontradas.has(identificador)) return;

            lista.innerHTML += criarCartao(
                placa.nome,
                fps,
                "FPS estimado",
                "referência 1080p · High",
                jogoCSV.page_url || ""
            );

            placasEncontradas.add(identificador);
        });
    }

    if (placasEncontradas.size === 0) {
        lista.innerHTML = `
            <p class="estado-vazio">
                Não encontramos resultados para essa configuração.
            </p>
        `;
    }

    mostrarMensagem(
        "msgJogo",
        placasEncontradas.size + " placa(s) encontrada(s)."
    );

    $("totalJogo").textContent = placasEncontradas.size + " resultados";
}


// ============================================================
// 13. FAVORITOS
// ============================================================

// Adiciona ou remove um favorito
function alternarFavorito(id, nome, tipo, fps) {
    const posicao = favoritos.findIndex(item => item.id === id);

    if (posicao >= 0) {
        favoritos.splice(posicao, 1);            // já existe: remove
    } else {
        favoritos.push({ id, nome, tipo, fps }); // não existe: adiciona
    }

    // Salva no navegador
    localStorage.setItem("favoritosNvidia", JSON.stringify(favoritos));

    $("contadorFavoritos").textContent = favoritos.length;

    mostrarFavoritos();

    // Atualiza a aba aberta para refletir o botão (♡/♥)
    if ($("painelGpu").hidden === false) pesquisarPorPlaca();
    if ($("painelJogo").hidden === false) pesquisarPorJogo();
}

// Desenha a lista da aba Favoritos
function mostrarFavoritos() {
    const lista = $("listaFavoritos");

    $("contadorFavoritos").textContent = favoritos.length;

    if (favoritos.length === 0) {
        lista.innerHTML = `
            <p class="estado-vazio">
                Você ainda não adicionou favoritos.
            </p>
        `;
        return;
    }

    lista.innerHTML = favoritos.map(item => `
        <article class="cartao-hardware">
            <span class="tipo-hardware">${escapar(item.tipo)}</span>
            <h3>${escapar(item.nome)}</h3>
            <p class="resultado-fps">
                ${item.fps ? Number(item.fps).toFixed(1) + " FPS" : "N/D"}
            </p>
            <button class="botao-favorito salvo" type="button"
                onclick='alternarFavorito(
                    ${argumentoJS(item.id)},
                    ${argumentoJS(item.nome)},
                    ${argumentoJS(item.tipo)},
                    ${argumentoJS(item.fps)}
                )'>
                Remover favorito
            </button>
        </article>
    `).join("");
}


// ============================================================
// 14. ABAS, CARREGAMENTO INICIAL E EVENTOS
// ============================================================

// Troca entre as abas (placa, jogo, favoritos)
function configurarAbas() {
    const abas = [
        ["abaGpu", "painelGpu"],
        ["abaJogo", "painelJogo"],
        ["abaFavoritos", "painelFavoritos"]
    ];

    abas.forEach(([idAba, idPainel]) => {
        $(idAba).addEventListener("click", () => {
            // Desativa todas as abas e esconde todos os painéis
            abas.forEach(([aba, painel]) => {
                $(aba).classList.remove("ativa");
                $(aba).setAttribute("aria-selected", "false");
                $(painel).hidden = true;
            });

            // Ativa só a aba clicada
            $(idAba).classList.add("ativa");
            $(idAba).setAttribute("aria-selected", "true");
            $(idPainel).hidden = false;

            if (idPainel === "painelFavoritos") {
                mostrarFavoritos();
            }
        });
    });
}

// Baixa os dados das duas APIs e prepara a tela
async function carregarDados() {
    mostrarMensagem("msgGpu", "Carregando dados das duas APIs...");

    try {
        // Baixa as duas fontes ao mesmo tempo
        const resultados = await Promise.allSettled([
            buscarJSON(API_OPEN + "/dashboard.json"),
            buscarCSV(API_JOGOS)
        ]);

        const dashboard = resultados[0].status === "fulfilled"
            ? resultados[0].value
            : null;

        const csvJogos = resultados[1].status === "fulfilled"
            ? resultados[1].value
            : null;

        if (!dashboard || !csvJogos) {
            throw new Error("Não foi possível carregar as duas fontes de dados.");
        }

        // API 1: catálogo e benchmarks (só placas NVIDIA e jogos)
        catalogoOpen = dashboard.games || [];

        registros = (dashboard.records || []).filter(item =>
            normalizar(item.gpu_vendor) === "nvidia" &&
            item.game_type === "game"
        );

        // API 2: CSV convertido em objetos
        jogos = lerCSV(csvJogos);

        // Monta as listas e preenche a tela
        montarJogosDisponiveis();
        montarPlacasDisponiveis();
        carregarSeletores();

        // Limpa a mensagem de "Carregando..." (sem mostrar "Dados carregados")
        mostrarMensagem("msgGpu", "");

        console.log("Catálogo Open:", catalogoOpen);
        console.log("Jogos CSV:", jogos.length);
        console.log("Benchmarks:", registros.length);

    } catch (erro) {
        console.error("Erro ao carregar dados:", erro);

        mostrarMensagem(
            "msgGpu",
            "Erro ao carregar as duas APIs. Verifique a conexão.",
            true
        );
    }
}

// ----- Eventos (ligam botões às funções) -----
$("buscarGpu").addEventListener("click", pesquisarPorPlaca);
$("botaoJogo").addEventListener("click", pesquisarPorJogo);

// Enter no campo de jogo também pesquisa
$("campoJogo").addEventListener("keydown", evento => {
    if (evento.key === "Enter") {
        pesquisarPorJogo();
    }
});

// Fecha o aviso, se existir na página
$("fecharAviso")?.addEventListener("click", () => {
    $("aviso").style.display = "none";
});

// ----- Início do programa -----
configurarAbas();
mostrarFavoritos();
carregarDados();