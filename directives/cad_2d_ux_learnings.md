# Diretriz DOE: CAD 2D, Topologia Conectada e UX de Precisão (`CasaPlanta 3D`)

## Causa dos Problemas Identificados (2026-12-05)
1. **Cancelamento e botões do mouse:** `handleSvgPointerDown` tratava qualquer clique diferente de `button === 1` (incluindo clique direito `button === 2`) como criação de vértice de parede; clicar no botão da ferramenta ativa não alternava de volta para `select`; `Esc` em `App.tsx` não limpava rascunhos locais em `FloorPlan2D.tsx`; o `<svg>` mantinha `cursor-crosshair` fixo.
2. **Z-Order e desconexão de quinas:** Alças circulares das pontas da parede eram renderizadas dentro do loop de paredes (sendo cobertas por paredes vizinhas). Arrastar uma ponta movia somente 1 parede e abria o canto; arrastar o corpo da parede não fazia nada.
3. **Snap de 5 cm e área por AABB:** Arredondamento fixo de `0.05 m` travava o ajuste fino sobre imagem de satélite inclinada, e `computeBuildingAudit` usava bounding box retangular `(maxX-minX)*(maxY-minY)` em vez da área real do polígono fechado.
4. **Satélite sem rotação na UI:** `rotationDeg` existia no modelo de dados, mas faltava controle na barra lateral, alinhamento por 2 pontos e rotação no `HouseView3D`.

## Solução Determinística
- **Mouse estrito:** `e.button === 1` faz pan; apenas `e.button === 0` cria/seleciona; `e.button === 2` (`onContextMenu` com `preventDefault()`) cancela a ferramenta ativa e volta para `select`.
- **Camada dedicada de alças (Z-order):** Todas as alças de seleção (pontas + alça central de movimento) devem ser renderizadas em um `<g>` separado **após** todas as paredes, zonas e móveis.
- **Topologia conectada:** Toda movimentação de ponta (`moveConnectedVertex`) ou de parede inteira (`moveWallWithConnections`) propaga automaticamente para extremidades vizinhas conectadas dentro da tolerância e sincroniza vértices das zonas associadas (com opção `keepConnected` + `Alt` para desconectar pontualmente).
- **Offset poligonal e área por Shoelace:** `offsetPolygonInward` normaliza a orientação via `signedPolygonArea` e calcula bissetrizes exatas; `computeBuildingAudit` usa `extractClosedWallLoop` + Shoelace para cravar áreas reais em terrenos inclinados (ex.: `507,82 m²`).

## Regras de Invariante (não regredir)
- `tool === 'select'` sempre usa `cursor-default` (nunca `cursor-crosshair`).
- Clicar novamente no botão da ferramenta ativa sempre retorna para `'select'`.
- Fechar um traçado sobre o 1º vértice (`>= 3` pontos) cria o trecho final, gera/atualiza a zona fechada e sai automaticamente para `'select'`.
- Operações de arraste contínuo (`pointermove`) gravam apenas 1 snapshot no histórico Undo (no `pointerdown` / `pointerup`), nunca 1 por frame.
