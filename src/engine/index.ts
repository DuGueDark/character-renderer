/**
 * Motor de cenas Minecraft: assets em arquivo, com formatos próprios.
 *
 * O núcleo é puro (sem DOM, sem Three). A ponte com o Three fica em
 * `./three.js` e o adaptador do personagem continua em `../three/`.
 */

export {
  ESPACOS_DE_ARMADURA,
  MotorDeAuthoring,
  criarMotorDeAuthoring,
  separarNomeDeBloco,
  type CenaJson,
  type CenaMalhada,
  type ItemNaMao,
  type ObjetoDaCena,
  type OpcoesDaMalhaDaCena,
  type OpcoesDoAuthoring,
  type OpcoesDoItemNaMao,
  type PersonagemDeAuthoring,
} from "./authoring.js";

export { ErroDoMotor, FORMATOS, VERSAO_DOS_FORMATOS } from "./formato.js";

export {
  OSSOS_DA_ANIMACAO,
  EASINGS,
  TocadorDeAnimacoes,
  amostrarAnimacao,
  aplicarQuadroNaPose,
  eventosEntre,
  lerAnimacao,
  type Animacao,
  type CanalDaAnimacao,
  type Easing,
  type EventoDaAnimacao,
  type Keyframe,
  type ModoDeCamada,
  type OpcoesDaCamada,
  type OssoDaAnimacao,
  type QuadroComposto,
  type QuadroDaAnimacao,
} from "./animacao.js";

export { lerBbmodel, type ModeloDoBlockbench, type TexturaDoBlockbench } from "./bbmodel.js";

export {
  condicaoCasa,
  lerBlockstate,
  resolverBlockstate,
  rotacionarQuads,
  type BlockstateJson,
  type CondicaoJson,
  type VarianteJson,
  type VarianteResolvida,
} from "./bloco.js";

export { lerCena, type CameraDaCena, type CenaDoArquivo } from "./cena.js";

export {
  OSSOS_DO_COSMETICO,
  lerCosmetico,
  resolucaoDoCosmetico,
  validarEscala,
  type Cosmetico,
  type OssoDoCosmetico,
} from "./cosmetico.js";

export {
  EMPUNHADURA_CENTRO,
  caixaDoModelo,
  extrudarTextura,
  lerElemento,
  pontoDeEmpunhadura,
  quadsDoModelo,
  resolverModelo,
  resolverTextura,
  type CaixaDoModelo,
  type Empunhadura,
  type MascaraDeSprite,
  type ModeloJson,
  type ModeloResolvido,
  type TransformacaoDeDisplay,
  type TransformacaoDeDisplayJson,
} from "./item.js";

export {
  FACES_DA_CAIXA,
  quadsDoElemento,
  rotacionarPonto,
  type ElementoDaCaixa,
  type FaceDaCaixa,
  type FaceDoElemento,
  type QuadDaCaixa,
} from "./modelo.js";

export {
  MinecraftEngine,
  TIPOS_DE_ASSET,
  criarMinecraftEngine,
  type AssetDoManifesto,
  type EntradaDoAsset,
  type LoaderDoAsset,
  type Manifesto,
  type OpcoesDoMotor,
  type PluginDoMotor,
  type TipoDeAsset,
} from "./motor.js";

export { descomprimirGzip, lerNbt, pareceGzip, type NbtLido, type NbtValor } from "./nbt.js";

export {
  PacoteDeAssets,
  criarPacoteDeAssets,
  type OpcoesDoPacote,
  type TipoDeModelo,
} from "./pacote.js";

export { lerSchematic, lerVarints, type SchematicLido } from "./schematic.js";

export {
  criarPonteDoMotor,
  type PonteDoMotor,
  type TexturaDoMotor,
  type ThreeDoMotor,
} from "./three.js";

export {
  blocoEm,
  definirBloco,
  indiceDaPaleta,
  indiceNoVolume,
  malharVolume,
  volumeDasRegioes,
  volumeVazio,
  type MalhaAgrupada,
  type MalhaSimples,
  type RegiaoDaCena,
  type VolumeDaCena,
} from "./volume.js";
