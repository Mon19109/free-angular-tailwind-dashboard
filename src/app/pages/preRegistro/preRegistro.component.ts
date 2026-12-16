import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, DestroyRef, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import { ThemeToggleButtonComponent } from '../../shared/components/common/theme-toggle/theme-toggle-button.component';
import { RegimenFiscalService } from '../../services/regimen-fiscal.service';
import { CodigoPostalLocalizacion, LocalidadesService } from '../../services/localidades.service';
import { DocumentoRegistroCompleto, SolicitudRegistroCompleto, TipoNegocioBff, PreregistroCompletoService } from '../../services/preregistro-completo.service';
import { PreRegistroService, TipoComercioCatalogo } from '../../services/preregistro.service';
import { ValidarAfiliacionService } from '../../services/validar-afiliacion.service';
import { AvancePreregistro, PreregistroAvanceService } from '../../services/preregistro-avance.service';
import { DocumentoRequerido } from './models/preregistro.models';


// ── Steps ────────────────────────────────────────────────────────────────────
import { StepAfiliacionComponent } from './components/afiliacion/step-afiliacion.component';
import { StepComercioComponent } from './components/comercio/step-comercio.component';
import { StepDatosComponent } from './components/datos-generales/step-datos.component';
import { StepAccesosComponent } from './components/accesos/step-accesos.component';
import { StepLiquidacionComponent } from './components/liquidacion/step-liquidacion.component';
import { StepDocumentosComponent } from './components/documentos/step-documentos.component';
import { TipoNegocio, TiposNegocioComponent } from './components/tipos-negocio/tipos-negocio.component';
import { ArbolNegocioComponent } from './components/arbol-negocio/arbol-negocio.component';

// ── Tipos locales ─────────────────────────────────────────────────────────────
type PasoWizard = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
type ModoReserva = 'NINGUNO' | 'MANUAL' | 'TRANSACCIONAL' | 'AUTOMÁTICO' | 'COMPLETO';
type TipoPersonaBeneficiario = 'fisica' | 'moral';
type TipoComisionista = 'existente' | 'nuevo';
type ReglaDocumento = Pick<DocumentoRequerido, 'numero' | 'obligatorio'>;
type NivelArbolNegocio = 'sub-afiliado' | 'entidad' | 'sucursal' | 'caja';
type ObjetoRespuestaPreregistro = Record<string, unknown>;
type PayloadPreRegistro = Record<string, unknown>;

interface NodoArbolNegocio {
  id: string;
  nombre: string;
  nivel: NivelArbolNegocio;
  ruta: string;
  hijos?: NodoArbolNegocio[];
}

interface ConfiguracionArbolNegocio {
  nivelPadre: 'Sub Afiliado' | 'Entidad' | 'Sucursal';
  mostrarEntidades: boolean;
  mostrarSucursales: boolean;
  mostrarCajas: boolean;
  entidadesBase: number;
  sucursalesBase: number;
  cajasBase: number;
}

interface BorradorPreRegistro {
  pasoActual: PasoWizard;
  pasosCompletados: number[];
  registroTerminado: boolean;
  afiliacion: { afiliacion: string };
  referrerNodeId?: number | null;
  comercio: { nivel: string; tipoComercio: string; tipoComercioId?: number; afiliacionComisionista: string };
  arbolNegocio: { numeroEntidades: string; numeroSucursales: string; numeroCajas: string; ubicacionSeleccionada: string; nivelSeleccionado: string; sucursalesPorEntidad: string; cajasPorSucursal: string; nombresArbol: string; nodosColapsados: string; nodosCompletados: string; nodoSeleccionado: string; datosPorSucursal: string; comercioPorNodo: string };
  comisionista: Record<string, string>;
  datos: Record<string, string | boolean>;
  accesos: Record<string, string | boolean>;
  liquidacion: Record<string, string | boolean>;
  documentos: Array<{ numero: number; archivoNombre?: string }>;
  documentosSucursalMismaEntidad?: Record<string, boolean>;
  documentosPorNodo?: Record<string, Record<number, { archivoNombre?: string }>>;
  payload?: unknown;
}

type DocumentoNodo = Pick<DocumentoRequerido, 'archivo' | 'archivoNombre'>;

@Component({
  selector: 'app-preregistro',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    ThemeToggleButtonComponent,
    StepAfiliacionComponent,
    StepComercioComponent,
    StepDatosComponent,
    StepAccesosComponent,
    StepLiquidacionComponent,
    StepDocumentosComponent,
    TiposNegocioComponent,
    ArbolNegocioComponent,
  ],
  templateUrl: './preRegistro.component.html',
  styleUrls: ['./preRegistro.component.css', '../../shared/components/processing-overlay/preregistro-popups.css'],
}) 
export class PreRegistroComponent {
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly regimenFiscalService = inject(RegimenFiscalService);
  private readonly localidadesService = inject(LocalidadesService);
  private readonly rutaPreregistro = inject(ActivatedRoute, { optional: true });
  private readonly routerPreregistro = inject(Router, { optional: true });
  private readonly avanceService = inject(PreregistroAvanceService);
  private readonly avanceKey = 'kashpay.preregistro.avance.v1';
  private arbolRegistrado: NodoArbolNegocio[] | null = null;
  private guidsRegistrados: Record<string, string> = {};
  private comprobanteAvance = '';
  private altaIntentada = false;
  private tiposElegidosPorNodo = new Set<string>();
  private contextoAlta: { arbol: NodoArbolNegocio[]; comercios: Record<string, { nivel: string; tipoComercio: string; tipoComercioId?: number; afiliacionComisionista: string }> } | null = null;
  prospectoCreado = false;
  private readonly preregistroCompletoService = inject(PreregistroCompletoService);
  private readonly preRegistroService = inject(PreRegistroService);
  private readonly validarAfiliacionService = inject(ValidarAfiliacionService);
  private readonly draftKey = 'kashpay.preregistro.draft.v1';
  private readonly payloadKey = 'kashpay.preregistro.payload.v1';
  private referrerNodeId: number | null = null;
  private readonly entidadFederativaNoIdentificada = 'No es Identificada';

  // ── Estado UI ────────────────────────────────────────────────────────────────
  pasoActual: PasoWizard = 0;
  pasosCompletados = new Set<number>();
  mostrarAyuda = false;
  mostrarComisionista = false;
  registroTerminado = false;
  nombreComercioRegistrado = '';
  enviandoPreRegistro = false;
  private comprobanteAfiliacion = '';
  private afiliacionValidada = '';
  private versionAfiliacion = 0;
  private proximaValidacionPermitida = 0;
  archivosInvalidos = false;
  borradorGuardado = false;
  errorCatalogos = '';
  errorEnvioPreRegistro = '';
  mostrarModalResultadoPreRegistro = false;
  errorPesoArchivo: { titulo: string; mensaje: string } | null = null;
  private readonly maximoBytesDocumento = 10 * 1024 * 1024;
  resultadoPreRegistroExitoso = false;
  private finalizacionPendiente = false;
  tituloResultadoPreRegistro = '';
  mensajeResultadoPreRegistro = '';
  validandoAfiliacion = false;
  errorAfiliacion = '';
  tipoPersonaBeneficiario: TipoPersonaBeneficiario = 'fisica';
  datosBeneficiarioIgualComercio = false;
  modoReservaActual: ModoReserva = 'NINGUNO';
  tiposComercio: string[] = [];
  tipoNegocioSeleccionado?: TipoNegocio;
  private typeOfBusinessPorTipoComercio: Record<string, number> = {};
  private tiposComercioCatalogoPorNivel: Record<string, Array<{ id: number; nombre: string }>> = {};
  private tiposComercioCatalogoSolicitados = new Set<string>();
  localidadesFiscal: CodigoPostalLocalizacion[] = [];
  localidadesComercial: CodigoPostalLocalizacion[] = [];
  localidadesRepresentante: CodigoPostalLocalizacion[] = [];
  cargandoLocalidadesFiscal = false;
  cargandoLocalidadesComercial = false;
  cargandoLocalidadesRepresentante = false;
  private documentosPorNodo: Record<string, Record<number, DocumentoNodo>> = {};
  private documentosSucursalMismaEntidad: Record<string, boolean> = {};
  private contextoComercio: 'paquete' | 'caja' = 'paquete';
  // ── Datos estáticos (los consume el HTML y los steps vía [input]) ────────────
  readonly pasos = [
    { numero: 1, titulo: 'Descripción del Comercio' },
    { numero: 2, titulo: 'Datos Generales' },
    { numero: 3, titulo: 'Accesos a la Plataforma y Terminales TPV' },
    { numero: 4, titulo: 'Cuenta para Liquidación' },
    { numero: 5, titulo: 'Documentos del Comercio' },
  ];

  readonly requisitos = [
    'Acta constitutiva para persona moral.',
    'Poder vigente del representante legal.',
    'Constancia de situación fiscal reciente y completa.',
    'Identificación oficial vigente del representante legal. (INE y/o PASAPORTE VIGENTE)',
    'Datos de contacto del mismo representante legal. (Teléfono oficina, celular y correo electrónico)',
    'Relación y contactos de las personas responsables en el proyecto.',
    'Comprobante de domicilio no mayor a 3 meses.',
    'Correo electrónico y teléfono móvil activos.',
  ];


  // ── Objeto datos (agrupa estáticos para el HTML) ──────────────────────────────
  get datos() {
    return {
      pasos: this.pasos,
      requisitos: this.requisitos,
      niveles: this.niveles,
      modosReserva: this.modosReserva,
      tiposCuenta: this.tiposCuenta,
      tiposPersona: this.tiposPersona,
      departamentos: this.departamentos,
      ciudades: this.ciudades,
      regimenesFiscales: this.regimenesFiscales,
      girosComerciales: this.girosComerciales,
    };
  }


  readonly niveles = ['Sub Afiliado', 'Entidad', 'Sucursal', 'Caja', 'Referenciador', 'Comisionista'];
  readonly modosReserva: ModoReserva[] = ['NINGUNO', 'MANUAL', 'TRANSACCIONAL', 'AUTOMÁTICO', 'COMPLETO'];
  readonly tiposCuenta = ['CLABE'];
  readonly tiposPersona = ['PF', 'PM'];
  private readonly bancosPorClaveClabe: Record<string, string> = {
    '002': 'BANAMEX',
    '006': 'BANCOMEXT',
    '009': 'BANOBRAS',
    '012': 'BBVA MEXICO',
    '014': 'SANTANDER',
    '019': 'BANJERCITO',
    '021': 'HSBC',
    '030': 'BAJIO',
    '032': 'IXE',
    '036': 'INBURSA',
    '042': 'MIFEL',
    '044': 'SCOTIABANK',
    '058': 'BANREGIO',
    '059': 'INVEX',
    '060': 'BANSI',
    '062': 'AFIRME',
    '072': 'BANORTE',
    '106': 'BANK OF AMERICA',
    '108': 'MUFG',
    '110': 'JP MORGAN',
    '112': 'BMONEX',
    '113': 'VE POR MAS',
    '127': 'AZTECA',
    '128': 'AUTOFIN',
    '129': 'BARCLAYS',
    '130': 'COMPARTAMOS',
    '132': 'MULTIVA',
    '133': 'ACTINVER',
    '136': 'INTERCAM BANCO',
    '137': 'BANCOPPEL',
    '138': 'ABC CAPITAL',
    '140': 'CONSUBANCO',
    '141': 'VOLKSWAGEN',
    '143': 'CIBANCO',
    '145': 'BBASE',
    '147': 'BANKAOOL',
    '148': 'PAGATODO',
    '150': 'INMOBILIARIO',
    '152': 'BANCREA',
    '154': 'BANCO COVALTO',
    '156': 'SABADELL',
    '157': 'SHINHAN',
    '158': 'MIZUHO BANK',
    '160': 'BANCO S3',
    '166': 'BANCO FINTERRA',
    '168': 'HIPOTECARIA FEDERAL',
    '600': 'MONEXCB',
    '601': 'GBM',
    '602': 'MASARI',
    '605': 'VALUE',
    '606': 'ESTRUCTURADORES',
    '608': 'VECTOR',
    '610': 'B&B',
    '614': 'ACCIVAL',
    '616': 'FINAMEX',
    '617': 'VALMEX',
    '618': 'UNICA',
    '619': 'MAPFRE',
    '620': 'PROFUTURO',
    '621': 'CB ACTINVER',
    '622': 'OACTIN',
    '623': 'SKANDIA',
    '626': 'CBDEUTSCHE',
    '627': 'ZURICH',
    '628': 'ZURICHVI',
    '629': 'SU CASITA',
    '630': 'CB INTERCAM',
    '631': 'CI BOLSA',
    '632': 'BULLTICK CB',
    '633': 'STERLING',
    '634': 'FINCOMUN',
    '636': 'HDI SEGUROS',
    '637': 'ORDER',
    '638': 'AKALA',
    '640': 'CB JPMORGAN',
    '642': 'REFORMA',
    '646': 'STP',
    '647': 'TELECOMM',
    '648': 'EVERCORE',
    '649': 'SKANDIA',
    '651': 'SEGMTY',
    '652': 'ASEA',
    '653': 'KUSPIT',
    '655': 'SOFIEXPRESS',
    '656': 'UNAGRA',
    '659': 'OPCIONES EMPRESARIALES DEL NOROESTE',
    '670': 'LIBERTAD',
    '677': 'CAJA POP MEXICA',
    '680': 'CRISTOBAL COLON',
    '683': 'CAJA TELEFONIST',
    '684': 'TRANSFER',
    '685': 'FONDO',
    '686': 'INVERCAP',
    '689': 'FOMPED',
  };
  readonly departamentos = ['Antioquia', 'Bogotá D.C.', 'Valle del Cauca', 'Atlántico'];
  readonly ciudades = ['Medellín', 'Bogotá', 'Cali', 'Barranquilla'];
  regimenesFiscales: string[] = [];
  readonly girosComerciales: string[] = [];
  readonly tiposComercioPorNivel: Record<string, string[]> = {
    'Sub Afiliado': ['Empresa Holding'],
    'Entidad': ['Empresa Grupo', 'Persona Física'],
    'Sucursal': ['Sucursales de Grupo', 'Sucursal Persona Física', 'Sucursales Únicas'],
    'Caja': ['Cuenta Terminal Pin Rapido'],
    'Referenciador': [], 'Promotor': [], 'Comisionista': [],
  };

  readonly datosGeneralesPorTipo: Record<string, string[]> = {
    'Empresa Grupo': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Empresa Agrupadora': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Entidad Agrupadora': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Persona Física': ['tipoPersona', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'nombreComercial', 'regimenFiscal', 'giroComercial', 'descripcionGiro', 'mcc', 'rfc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Empresa Holding': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Sucursales de Grupo': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Sucursal Persona Física': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Sucursales Únicas': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Caja con Tarjeta sólo Fondeo': [], 'Caja con Tarjeta SPEI': [],
    'Cuenta Entidad': [], 'Cuenta Terminal': [], 'Cuenta Terminal Pin Rapido': [],
    'Referenciador': ['tipoPersona', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'nombreComercial', 'giroComercial', 'descripcionGiro', 'mcc', 'rfc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Comisionista': ['tipoPersona', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'nombreComercial', 'giroComercial', 'descripcionGiro', 'mcc', 'rfc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],

  };

  readonly documentos: DocumentoRequerido[] = [
    { numero: 1, nombre: 'Comprobante de domicilio', obligatorio: true },
    { numero: 2, nombre: 'Acta Constitutiva', obligatorio: true },
    { numero: 3, nombre: 'Identificación Oficial del Propietario', obligatorio: true },
    { numero: 4, nombre: 'Contrato', obligatorio: false },
    { numero: 5, nombre: 'Imagen Frente', obligatorio: true },
    { numero: 6, nombre: 'Imagen Interior', obligatorio: true },
    { numero: 7, nombre: 'Imagen Interior 2 del comercio', obligatorio: false },
    { numero: 8, nombre: 'Escrituras Públicas', obligatorio: false },
    { numero: 9, nombre: 'Poder del Representante', obligatorio: false },
    { numero: 10, nombre: 'Constancia Situación Fiscal', obligatorio: true },
    { numero: 11, nombre: 'E-Firma', obligatorio: false },
    { numero: 12, nombre: 'Identificación Oficial del Representante Legal', obligatorio: true },
    { numero: 13, nombre: 'Identificación Oficial de un tercero', obligatorio: false },
    { numero: 14, nombre: 'Carátula de Estado de Cuenta', obligatorio: true },
  ];

  readonly documentosPorTipoComercio: Record<string, ReglaDocumento[]> = {
    'Empresa Holding': [
      { numero: 1, obligatorio: true },
      { numero: 2, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 8, obligatorio: false },
      { numero: 9, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
      { numero: 12, obligatorio: false },
      { numero: 13, obligatorio: false },
    ],
    'Empresa Grupo': [
      { numero: 1, obligatorio: true },
      { numero: 2, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 8, obligatorio: false },
      { numero: 9, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
      { numero: 12, obligatorio: false },
      { numero: 13, obligatorio: false },
    ],
    'Empresa Agrupadora': [
      { numero: 1, obligatorio: true },
      { numero: 2, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 8, obligatorio: false },
      { numero: 9, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
      { numero: 12, obligatorio: false },
      { numero: 13, obligatorio: false },
    ],
    'Entidad Agrupadora': [
      { numero: 1, obligatorio: true },
      { numero: 2, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 8, obligatorio: false },
      { numero: 9, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
      { numero: 12, obligatorio: false },
      { numero: 13, obligatorio: false },
    ],
    'Sucursales de Grupo': [
      { numero: 1, obligatorio: true },
      { numero: 2, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 8, obligatorio: false },
      { numero: 9, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
      { numero: 12, obligatorio: false },
      { numero: 13, obligatorio: false },
    ],
    'Persona Física': [
      { numero: 1, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: true },
      { numero: 6, obligatorio: true },
      { numero: 7, obligatorio: true },
      { numero: 10, obligatorio: true },
      { numero: 11, obligatorio: false },
    ],
    'Sucursal Persona Física': [
      { numero: 1, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: true },
      { numero: 6, obligatorio: true },
      { numero: 7, obligatorio: true },
      { numero: 10, obligatorio: true },
      { numero: 11, obligatorio: false },
    ],
    'Referenciador': [
      { numero: 1, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
    ],
    'Comisionista': [
      { numero: 1, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
    ],
    'Sucursales Únicas': [
      { numero: 1, obligatorio: true },
      { numero: 2, obligatorio: true },
      { numero: 3, obligatorio: true },
      { numero: 4, obligatorio: false },
      { numero: 5, obligatorio: false },
      { numero: 6, obligatorio: false },
      { numero: 7, obligatorio: false },
      { numero: 8, obligatorio: false },
      { numero: 9, obligatorio: false },
      { numero: 10, obligatorio: false },
      { numero: 11, obligatorio: false },
      { numero: 12, obligatorio: false },
      { numero: 13, obligatorio: false },
    ],
    'Caja con Tarjeta sólo Fondeo': [],
    'Caja con Tarjeta SPEI': [],
    'Cuenta Entidad': [],
    'Cuenta Terminal': [],
    'Cuenta Terminal Pin Rapido': [],
  };

  // ── Formularios ──────────────────────────────────────────────────────────────
  readonly afiliacionForm = this.fb.nonNullable.group({
    afiliacion: ['2501112', [Validators.required, Validators.maxLength(20), Validators.pattern(/^[0-9]+$/)]],
  });

  readonly comercioForm = this.fb.nonNullable.group({
    nivel: ['', Validators.required],
    tipoComercio: ['', Validators.required],
    tipoComercioId: [0],
    afiliacionComisionista: [''],
  });

  readonly arbolNegocioForm = this.fb.nonNullable.group({
    numeroEntidades: ['1', [Validators.required, Validators.min(1), Validators.pattern(/^[1-9]\d*$/)]],
    numeroSucursales: ['1', [Validators.required, Validators.min(1), Validators.pattern(/^[1-9]\d*$/)]],
    numeroCajas: ['1', [Validators.required, Validators.min(1), Validators.pattern(/^[1-9]\d*$/)]],
    ubicacionSeleccionada: [''],
    nivelSeleccionado: [''],
    sucursalesPorEntidad: [''],
    cajasPorSucursal: [''],
    nombresArbol: [''],
    nodosColapsados: [''],
    nodosCompletados: [''],
    nodosGuardados: [''],
    nodosDocumentosGuardados: [''],
    nodoSeleccionado: [''],
    datosPorSucursal: [''],
    comercioPorNodo: [''],
    accesosPorSucursal: [''],
    liquidacionPorNodo: [''],
  });

  private readonly emailValidator = Validators.pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);

  readonly datosForm = this.fb.nonNullable.group({
    razonSocial: [''], nombreComercial: [''], rfc: [''],
    regimenFiscal: [''], giroComercial: [''], giroId: [''], descripcionGiro: [''], mcc: [''],
    mismaInfoFiscalEntidad: [false],
    mismaInfoAcceso: [false],
    mismaInfoAccesoRepresentante: [false],
    nombreAcceso: [''], apellidoPaternoAcceso: [''], apellidoMaternoAcceso: [''],
    nombre: [''], apellidoPaterno: [''], apellidoMaterno: [''], curp: [''], actividad: [''], actividadId: [''],
    tipoPersona: ['', Validators.required],
    correo: ['', [Validators.required, Validators.email, this.emailValidator]],
    telefono: ['', [Validators.required, Validators.pattern(/^\d{10}$/)]],
    departamento: ['', Validators.required],
    ciudad: ['', Validators.required],
    direccionComercial: ['', Validators.required],
    codigoPostal: [''], tipoVialidad: [''], nombreVialidad: [''],
    numeroExterior: [''], numeroInterior: [''], colonia: [''],
    localidad: [''], municipio: [''], entidadFederativa: [''],
    locationID: [''],
    entreCalle: [''], yCalle: [''],
    nombreRepresentante: ['', Validators.required], apellidoPaternoRepresentante: [''], apellidoMaternoRepresentante: [''],
    calleRepresentante: [''], numeroExteriorRepresentante: ['', Validators.required], numeroInteriorRepresentante: [''],
    codigoPostalRepresentante: [''], coloniaRepresentante: [''],
    municipioRepresentante: [''], estadoRepresentante: [''], locationIDRepresentante: [''],
    correoRepresentante: [''], telefonoRepresentante: [''], telefonoAdicionalRepresentante: [''],

    mismoDomicilio: [false],




    codigoPostalComercial: ['', [Validators.required, Validators.maxLength(10)]],
    tipoVialidadComercial: ['', Validators.required],
    nombreVialidadComercial: ['', Validators.required],
    numeroExteriorComercial: ['', Validators.required],
    numeroInteriorComercial: [''],
    coloniaComercial: ['', Validators.required],
    localidadComercial: ['', Validators.required],
    municipioComercial: ['', Validators.required],
    entidadFederativaComercial: ['', Validators.required],
    locationIDComercial: [''],
    entreCalleComercial: ['', Validators.required],
    yCalleComercial: ['', Validators.required],

    correoComercial: ['', [Validators.email]],
    nombreContactoComercial: [''],
    apellidoPaternoContactoComercial: [''],
    apellidoMaternoContactoComercial: [''],
    telefonoComercial: ['', [Validators.minLength(10), Validators.maxLength(10), Validators.pattern(/^\d{10}$/)]],
    telefonoAdicionalComercial: ['', [Validators.minLength(10), Validators.maxLength(10), Validators.pattern(/^\d{10}$/)]],



  });

  private readonly camposDinamicosOpcionales = [
    'numeroInterior', 'entreCalle', 'yCalle',
    'correoComercial', 'telefonoComercial', 'telefonoAdicionalComercial'
  ];

private readonly camposInfoFiscalEntidad = [
  'razonSocial', 'rfc', 'regimenFiscal',
  'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'actividadId',
  'giroComercial', 'giroId', 'descripcionGiro', 'mcc',
  'tipoPersona',
  'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior',
  'colonia', 'localidad', 'municipio', 'entidadFederativa', 'locationID', 'entreCalle', 'yCalle',
];

  private readonly camposInfoFiscalCompartidaPersona = [
    'regimenFiscal',
    'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior',
    'colonia', 'localidad', 'municipio', 'entidadFederativa', 'locationID', 'entreCalle', 'yCalle',
  ];
  private readonly todosCamposDinamicos: string[] = Array.from(
    new Set(Object.values(this.datosGeneralesPorTipo).flat())
  );



  private readonly tiposConRepresentante = ['Empresa Holding', 'Empresa Grupo', 'Empresa Agrupadora', 'Entidad Agrupadora', 'Sucursales de Grupo', 'Sucursales Únicas'];
  private readonly tiposSinRepresentante = ['Persona Física', 'Sucursal Persona Física', 'Referenciador', 'Comisionista'];
  private readonly tiposCaja = ['Caja con Tarjeta sólo Fondeo', 'Caja con Tarjeta SPEI', 'Cuenta Entidad', 'Cuenta Terminal', 'Cuenta Terminal Pin Rapido'];
  private readonly camposNombreRepresentante = ['nombreRepresentante', 'apellidoPaternoRepresentante', 'apellidoMaternoRepresentante'];
  private readonly camposNombreRepresentanteObligatorios = ['nombreRepresentante', 'apellidoPaternoRepresentante', 'apellidoMaternoRepresentante'];
  private readonly camposDireccionRepresentante = ['calleRepresentante', 'numeroExteriorRepresentante', 'numeroInteriorRepresentante', 'codigoPostalRepresentante', 'coloniaRepresentante', 'municipioRepresentante', 'estadoRepresentante', 'locationIDRepresentante'];
  private readonly camposDireccionRepresentanteObligatorios = ['calleRepresentante', 'numeroExteriorRepresentante', 'codigoPostalRepresentante', 'coloniaRepresentante', 'municipioRepresentante', 'estadoRepresentante'];
  private readonly nivelContactoAccesoPorPaquete: Record<string, string> = {
    'comercio-unico': 'Sucursal',
    'sucursales-multiples': 'Entidad',
    'empresa-holding': 'Sub Afiliado',
    'auditor-unico': 'Entidad',
  };

  private get mostrarRepresentante(): boolean {
    return this.requiereDatosRepresentante(this.tipoComercioEfectivoActual(), this.datosForm.controls.tipoPersona.value);
  }

  private get mostrarNombreRepresentante(): boolean {
    return this.mostrarRepresentante && this.datosForm.controls.tipoPersona.value !== 'PF';
  }

  private get mostrarDireccionRepresentante(): boolean {
    return this.mostrarRepresentante;
  }

  private actualizarValidadoresDatos(): void {
    const activos = new Set(this.camposDatosGenerales);
    this.todosCamposDinamicos.forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      const debeSerObligatorio = activos.has(nombre) && !this.camposDinamicosOpcionales.includes(nombre);
      control.setValidators(this.validadoresDatosPorCampo(nombre, debeSerObligatorio));
      control.updateValueAndValidity({ emitEvent: false });
    });






    const controlesCondicionales = [
      'tipoPersona',
      'correo',
      'telefono',
      'departamento',
      'ciudad',
      'direccionComercial'
    ];

    controlesCondicionales.forEach(nombre => {

      const control = this.datosForm.get(nombre);

      if (!control) return;

      const esContactoDescripcion = this.mostrarContactoAccesoDescripcion
        && ['correo', 'telefono'].includes(nombre);
      const obligatorio = this.camposDatosGenerales.includes(nombre) || esContactoDescripcion;

      control.setValidators(this.validadoresDatosPorCampo(nombre, obligatorio));

      control.updateValueAndValidity({ emitEvent: false });

    });

    ['nombreAcceso', 'apellidoPaternoAcceso', 'apellidoMaternoAcceso'].forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      control.clearValidators();
      control.updateValueAndValidity({ emitEvent: false });
    });












    const mostrarRep = this.mostrarRepresentante;
    const mostrarDirRep = this.mostrarDireccionRepresentante;
    const mostrarNombreRep = this.mostrarNombreRepresentante;

    this.camposNombreRepresentante.forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      const obligatorio = mostrarNombreRep && this.camposNombreRepresentanteObligatorios.includes(nombre);
      control.setValidators(this.validadoresDatosPorCampo(nombre, obligatorio));
      if (!mostrarNombreRep) control.setValue('', { emitEvent: false });
      control.updateValueAndValidity({ emitEvent: false });
    });

    this.camposDireccionRepresentanteObligatorios.forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      control.setValidators(this.validadoresDatosPorCampo(nombre, mostrarDirRep));
      control.updateValueAndValidity({ emitEvent: false });
    });

    if (!mostrarDirRep) {
      this.camposDireccionRepresentante.forEach(nombre => {
        const control = this.datosForm.get(nombre);
        if (!control) return;
        control.setValue('', { emitEvent: false });
        control.updateValueAndValidity({ emitEvent: false });
      });
      this.localidadesRepresentante = [];
      this.cargandoLocalidadesRepresentante = false;
    }

    const correoRep = this.datosForm.get('correoRepresentante');
    correoRep?.setValidators([Validators.email, this.emailValidator]);
    correoRep?.updateValueAndValidity({ emitEvent: false });

    const telRep = this.datosForm.get('telefonoRepresentante');
    telRep?.setValidators(this.validadoresDatosPorCampo('telefonoRepresentante', false));
    telRep?.updateValueAndValidity({ emitEvent: false });

    [
      'codigoPostalComercial',
      'tipoVialidadComercial',
      'nombreVialidadComercial',
      'numeroExteriorComercial',
      'coloniaComercial',
      'localidadComercial',
      'municipioComercial',
      'entidadFederativaComercial',
      'entreCalleComercial',
      'yCalleComercial',
    ].forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      control.setValidators(this.validadoresDatosPorCampo(nombre, true));
      control.updateValueAndValidity({ emitEvent: false });
    });

    this.actualizarValidadoresActividadYGiro();

    if (this.pasoGeneralesDebeSaltarse && this.liquidacionForm.controls.beneficiarioIgualComercio.value) {
      this.liquidacionForm.controls.beneficiarioIgualComercio.setValue(false, { emitEvent: false });
      this.actualizarEstadoLiquidacion(false);
    }

  }

  private actualizarValidadoresActividadYGiro(): void {
    const tipoPersona = this.datosForm.controls.tipoPersona.value;
    const esPersonaFisica = tipoPersona === 'PF';
    const esPersonaMoral = tipoPersona === 'PM';

    ['giroComercial', 'giroId', 'descripcionGiro', 'mcc'].forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      const obligatorio = esPersonaMoral && this.camposDatosGenerales.includes('descripcionGiro');
      const validadores = this.validadoresDatosPorCampo(nombre, obligatorio);
      if (obligatorio && ['giroId', 'mcc'].includes(nombre)) {
        validadores.push(c => this.codigoGiroValido(c.value) ? null : { giroInvalido: true });
      }
      control.setValidators(validadores);
      if (!esPersonaMoral) control.setValue('', { emitEvent: false });
      control.updateValueAndValidity({ emitEvent: false });
    });

    const actividad = this.datosForm.controls.actividad;
    const actividadId = this.datosForm.controls.actividadId;
    const actividadObligatoria = esPersonaFisica && this.camposDatosGenerales.includes('actividad');
    actividad.setValidators(actividadObligatoria ? [Validators.required] : []);
    actividadId.setValidators(actividadObligatoria ? [Validators.required] : []);
    if (!esPersonaFisica) {
      actividad.setValue('', { emitEvent: false });
      actividadId.setValue('', { emitEvent: false });
    }
    actividad.updateValueAndValidity({ emitEvent: false });
    actividadId.updateValueAndValidity({ emitEvent: false });

    ['nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp'].forEach(nombre => {
      const control = this.datosForm.get(nombre);
      if (!control) return;
      const obligatorio = esPersonaFisica && this.camposDatosGenerales.includes(nombre);
      control.setValidators(this.validadoresDatosPorCampo(nombre, obligatorio));
      if (!esPersonaFisica) control.setValue('', { emitEvent: false });
      control.updateValueAndValidity({ emitEvent: false });
    });

    const razonSocial = this.datosForm.controls.razonSocial;
    const razonSocialObligatoria = esPersonaMoral && this.camposDatosGenerales.includes('razonSocial');
    razonSocial.setValidators(this.validadoresDatosPorCampo('razonSocial', razonSocialObligatoria));
    if (!esPersonaMoral) razonSocial.setValue('', { emitEvent: false });
    razonSocial.updateValueAndValidity({ emitEvent: false });
  }

  readonly accesosForm = this.fb.nonNullable.group({
    modoReserva: ['NINGUNO' as ModoReserva, Validators.required],
    reservaSplit: [''],
    adminNombre: ['', Validators.required], adminPaterno: ['', Validators.required], adminMaterno: ['', Validators.required],
    adminCorreo: ['', [Validators.required, Validators.email]],
    adminConfirmarCorreo: ['', [Validators.required, Validators.email]],
    adminTelefono: ['', [Validators.required, Validators.pattern(/^\d{10}$/)]],
    perfilReservaNombre: [''], perfilReservaPaterno: [''], perfilReservaMaterno: [''],
    perfilReservaCorreo: [''], perfilReservaConfirmarCorreo: [''], perfilReservaTelefono: [''],
    cajasTPV: ['1', [Validators.required, Validators.pattern(/^[1-9]\d*$/)]],
    tieneSupervisor: ['si', Validators.required],
    pinAdministrador: [''], pinCorreo: [''], pinConfirmarCorreo: [''], pinContrasena: [''],
  }, {
    validators: [
      this.camposCoincidenValidator('adminCorreo', 'adminConfirmarCorreo', 'adminCorreosDistintos'),
      this.camposCoincidenValidator('perfilReservaCorreo', 'perfilReservaConfirmarCorreo', 'perfilCorreosDistintos'),
      this.camposCoincidenValidator('pinCorreo', 'pinConfirmarCorreo', 'pinCorreosDistintos'),
      this.rangoSplitReservaValidator(),
    ],
  });

  readonly liquidacionForm = this.fb.nonNullable.group({
    cuentaFueraRed: ['no', Validators.required],
    digitoVerificador: ['', [Validators.required, Validators.minLength(5), Validators.maxLength(5), Validators.pattern(/^\d{5}$/)]],
    tipoPersonaBeneficiario: ['fisica' as TipoPersonaBeneficiario, Validators.required],
    beneficiarioIgualComercio: [false],
    nombreBeneficiario: ['', Validators.required], apellidoPaternoBeneficiario: ['', Validators.required],
    apellidoMaternoBeneficiario: ['', Validators.required],
    correoBeneficiario: ['', [Validators.required, Validators.email]],
    direccionBeneficiario: ['', Validators.required], rfcBeneficiario: ['', [Validators.required, Validators.maxLength(13), this.rfcValidator()]],
    actividadBeneficiario: ['', Validators.required], giroBeneficiario: ['', Validators.required],
    tipoCuenta: ['CLABE', Validators.required],
    cuentaClabe: ['', Validators.required],
    nombreBanco: ['', Validators.required], direccionBanco: ['', Validators.required],
    telefonoBanco: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(10), Validators.pattern(/^\d{10}$/)]],
    emailBanco: ['', [Validators.required, Validators.email]],
  });

  readonly comisionistaForm = this.fb.nonNullable.group({
    tipo: ['existente' as TipoComisionista, Validators.required],
    afiliacion: [''], correo: [''], confirmarCorreo: [''],
    telefono: ['', [Validators.minLength(10), Validators.maxLength(10), Validators.pattern(/^\d{10}$/)]],
    nombre: [''], paterno: [''], materno: [''],
    rfc: ['', [Validators.maxLength(13), this.rfcValidator()]],
  }, {
    validators: [this.camposCoincidenValidator('correo', 'confirmarCorreo', 'comisionistaCorreosDistintos')],
  });

  // ── Constructor ──────────────────────────────────────────────────────────────
  constructor() {
    for (const form of [this.datosForm, this.comercioForm] as AbstractControl[]) {
      form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
        const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value;
        if (this.prospectoCreado && nodoId && form.dirty && !this.enviandoPreRegistro) this.invalidarGuardadoNodo(nodoId);
      });
    }
    this.afiliacionForm.controls.afiliacion.valueChanges
      .pipe(distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => { this.invalidarComprobanteAfiliacion(); this.errorAfiliacion = ''; });
    for (const tipo of ['Entidad Agrupadora con auditor', 'Entidad Agrupadora con supervisor']) {
      this.datosGeneralesPorTipo[tipo] = this.datosGeneralesPorTipo['Entidad Agrupadora'];
      this.documentosPorTipoComercio[tipo] = this.documentosPorTipoComercio['Entidad Agrupadora'];
      this.tiposConRepresentante.push(tipo);
    }
    this.actualizarValidadoresAccesos(this.accesosForm.controls.modoReserva.value);
    this.actualizarEstadoLiquidacion(this.liquidacionForm.controls.beneficiarioIgualComercio.value);

    this.accesosForm.controls.modoReserva.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(modo => this.actualizarValidadoresAccesos(modo as ModoReserva));

    this.accesosForm.controls.tieneSupervisor.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.actualizarValidadoresAccesos(this.accesosForm.controls.modoReserva.value as ModoReserva));

    this.liquidacionForm.controls.beneficiarioIgualComercio.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(checked => this.actualizarEstadoLiquidacion(checked));

    this.liquidacionForm.controls.tipoPersonaBeneficiario.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(tipo => {
        this.tipoPersonaBeneficiario = tipo as TipoPersonaBeneficiario;
        this.actualizarValidadoresBeneficiario(tipo as TipoPersonaBeneficiario);
      });

    this.liquidacionForm.controls.tipoCuenta.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(tipo => this.actualizarValidadorCuentaLiquidacion(tipo));

    this.liquidacionForm.controls.cuentaClabe.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(clabe => this.actualizarBancoDesdeClabe(clabe));

    const sincronizar = () => { if (this.datosBeneficiarioIgualComercio) this.sincronizarBeneficiarioDesdeComercio(); };
    this.comercioForm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sincronizar);
    this.datosForm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(sincronizar);

    this.datosForm.controls.tipoPersona.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.actualizarValidadoresDatos());

    this.datosForm.controls.codigoPostal.valueChanges
      .pipe(
        debounceTime(500),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(codigoPostal => this.consultarLocalidadesPorCodigoPostal(codigoPostal, 'DF'));

    this.datosForm.controls.codigoPostalComercial.valueChanges
      .pipe(
        debounceTime(500),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(codigoPostal => this.consultarLocalidadesPorCodigoPostal(codigoPostal, 'DC'));

    this.datosForm.controls.codigoPostalRepresentante.valueChanges
      .pipe(
        debounceTime(500),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(codigoPostal => this.consultarLocalidadesPorCodigoPostal(codigoPostal, 'REP'));

    this.datosForm.get('mismoDomicilio')?.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(valor => {

        if (valor) {
          this.copiarDomicilioFiscal();
        }
        this.actualizarValidadoresDatos();

      });

    this.comercioForm.controls.nivel.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(nivel => {
        this.tiposComercio = this.filtrarTiposComercioPorPaquete(nivel, this.tiposComercioPorNivel[nivel] ?? []);
        this.cargarTiposComercioCatalogo(nivel);
        const esSinTipo = ['Referenciador', 'Comisionista'].includes(nivel);
        const tipoAutomatico = this.tiposComercio.length === 1 ? this.tiposComercio[0] : '';

        if (esSinTipo) {
          this.comercioForm.controls.tipoComercio.clearValidators();
          this.comercioForm.controls.tipoComercio.setValue('', { emitEvent: false });
        } else {
          this.comercioForm.controls.tipoComercio.setValidators([Validators.required]);
          if (tipoAutomatico) {
            this.comercioForm.controls.tipoComercio.setValue(tipoAutomatico, { emitEvent: false });
          }
        }
        this.comercioForm.controls.tipoComercio.updateValueAndValidity({ emitEvent: false });
        this.actualizarValidadoresDatos();
      });

    this.comercioForm.controls.tipoComercio.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(tipoComercio => {
        const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value;
        if (nodoId && tipoComercio) this.tiposElegidosPorNodo.add(nodoId);
        this.comercioForm.controls.tipoComercioId.setValue(this.typeOfBusinessPorTipoComercio[tipoComercio] ?? 0, { emitEvent: false });
        this.aplicarTipoPersonaPorTipoComercio(tipoComercio);
        this.actualizarValidadoresDatos();
      }); // 👈 antes no hacía nada

    try { if (!sessionStorage.getItem(this.avanceKey)) localStorage.removeItem(this.draftKey); } catch { /* no-op */ }
    this.tiposComercio = this.filtrarTiposComercioPorPaquete(
      this.comercioForm.controls.nivel.value,
      this.tiposComercioPorNivel[this.comercioForm.controls.nivel.value] ?? []
    );
    this.cargarRegimenesFiscales();
    this.actualizarValidadoresDatos();
    this.actualizarValidadorCuentaLiquidacion(this.liquidacionForm.controls.tipoCuenta.value);


  }

  private cargarRegimenesFiscales(): void {
    this.regimenFiscalService.getAllOptions(true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: regimenes => {
          this.regimenesFiscales = regimenes;
        },
        error: error => {
        void error;
          this.regimenesFiscales = [];
          this.errorCatalogos = 'No fue posible cargar los regímenes fiscales. Recarga la página cuando el servicio esté disponible.';
        }
      });
  }

  private cargarTiposComercioCatalogo(nivel: string): void {
    const idAffiliationType = this.idAffiliationTypePorNivel(nivel);
    if (!idAffiliationType) return;

    const cacheado = this.tiposComercioCatalogoPorNivel[nivel];
    if (cacheado) {
      this.aplicarTiposComercioCatalogo(nivel, cacheado);
      return;
    }

    if (this.tiposComercioCatalogoSolicitados.has(nivel)) return;
    this.tiposComercioCatalogoSolicitados.add(nivel);

    this.preRegistroService.getTiposComercio(idAffiliationType, true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: response => {
          console.info('[PreRegistro] catTypeOfBusinesses', { nivel, idAffiliationType, response });
          const tipos = this.extraerTiposComercioCatalogo(response);
          if (!tipos.length) return;
          this.tiposComercioCatalogoPorNivel[nivel] = tipos;
          this.aplicarTiposComercioCatalogo(nivel, tipos);
        },
        error: error => {
          void error;
          this.tiposComercioCatalogoSolicitados.delete(nivel);
          this.errorCatalogos = 'No fue posible cargar los tipos de comercio. Vuelve a seleccionar el nivel cuando el servicio esté disponible.';
        },
      });
  }

  private aplicarTiposComercioCatalogo(nivel: string, tipos: Array<{ id: number; nombre: string }>): void {
    this.typeOfBusinessPorTipoComercio = {
      ...this.typeOfBusinessPorTipoComercio,
      ...Object.fromEntries(tipos.map(tipo => [tipo.nombre, tipo.id])),
    };
    const tiposFiltrados = this.filtrarTiposComercioPorPaquete(
      nivel,
      tipos.map(tipo => tipo.nombre)
    );
    const esNivelActual = this.comercioForm.controls.nivel.value === nivel;
    if (esNivelActual) this.tiposComercio = tiposFiltrados;

    const tipoActual = this.comercioForm.controls.tipoComercio.value;
    if (!esNivelActual) {
      this.actualizarTipoComercioIdsGuardados(tipos);
      return;
    }

    if (nivel === 'Caja') {
      this.comercioForm.patchValue({
        tipoComercio: 'Cuenta Terminal Pin Rapido',
        tipoComercioId: this.typeOfBusinessPayload('', 'Cuenta Terminal Pin Rapido'),
      }, { emitEvent: false });
    } else if (tipoActual && !tiposFiltrados.includes(tipoActual)) {
      this.comercioForm.controls.tipoComercio.setValue('', { emitEvent: false });
      this.comercioForm.controls.tipoComercioId.setValue(0, { emitEvent: false });
    } else if (tipoActual) {
      this.comercioForm.controls.tipoComercioId.setValue(this.typeOfBusinessPorTipoComercio[tipoActual] ?? 0, { emitEvent: false });
    }
    this.actualizarTipoComercioIdsGuardados(tipos);
  }

  private idAffiliationTypePorNivel(nivel: string): number {
    const mapa: Record<string, number> = {
      'Sub Afiliado': 3,
      'Entidad': 4,
      'Sucursal': 5,
      'Caja': 6,
    };
    return mapa[nivel] ?? 0;
  }

  private filtrarTiposComercioPorPaquete(nivel: string, tipos: string[]): string[] {
    if (nivel === 'Caja') return ['Cuenta Terminal Pin Rapido'];
    if (this.tipoNegocioSeleccionado?.id === 'comercio-unico') {
      const tipoUnico = 'Sucursales Únicas';
      return tipos.includes(tipoUnico) ? [tipoUnico] : [];
    }

    if (this.contextoComercio === 'paquete' && nivel === 'Sub Afiliado') {
      return tipos.includes('Empresa Holding') ? ['Empresa Holding'] : [];
    }

    if (this.contextoComercio === 'paquete' && nivel === 'Entidad') {
      if (this.tipoNegocioSeleccionado?.id === 'auditor-unico') {
        const permitidosAuditor = ['Entidad Agrupadora con auditor', 'Entidad Agrupadora con supervisor'];
        return permitidosAuditor.filter(tipo => tipos.includes(tipo));
      }

      const permitidos = ['Persona Física', 'Empresa Grupo'];
      return permitidos.filter(tipo => tipos.includes(tipo));
    }

    return tipos;
  }

  private extraerTiposComercioCatalogo(response: unknown): Array<{ id: number; nombre: string }> {
    return this.extraerListaTiposComercio(response)
      .map(tipo => ({
        id: this.valorNumero(
          tipo.idTypeOfBusiness
          ?? tipo.typeOfBusiness
          ?? tipo.id
          ?? tipo.value
          ?? tipo.code
        ),
        nombre: this.valorTexto(
          tipo.description
          ?? tipo.descripcion
          ?? tipo.name
          ?? tipo.nombre
          ?? tipo.label
          ?? tipo.businessType
          ?? tipo.typeBusiness
        ),
      }))
      .filter(tipo => tipo.id > 0 && !!tipo.nombre);
  }

  private extraerListaTiposComercio(response: unknown): TipoComercioCatalogo[] {
    if (Array.isArray(response)) return response as TipoComercioCatalogo[];
    if (!response || typeof response !== 'object') return [];

    const body = response as Record<string, unknown>;
    const possibleLists = [
      body['data'],
      body['response'],
      body['result'],
      body['items'],
      body['object'],
      body['payload'],
      body['content'],
      body['typeOfBusinesses'],
      body['catTypeOfBusinesses'],
    ];

    const list = possibleLists.find(Array.isArray);
    if (Array.isArray(list)) return list as TipoComercioCatalogo[];

    for (const value of Object.values(body)) {
      const nestedList = this.extraerListaTiposComercio(value);
      if (nestedList.length) return nestedList;
    }

    return [];
  }

  private consultarLocalidadesPorCodigoPostal(codigoPostal: string, addressType: 'DF' | 'DC' | 'REP'): void {
    const cp = codigoPostal.trim();
    const campo = addressType === 'DF' ? 'codigoPostal' : addressType === 'DC' ? 'codigoPostalComercial' : 'codigoPostalRepresentante';
    const control = this.datosForm.controls[campo];
    if (!cp || cp.length > 10) {
      if (addressType === 'DF') this.localidadesFiscal = [];
      if (addressType === 'DC') this.localidadesComercial = [];
      if (addressType === 'REP') this.localidadesRepresentante = [];
      if (addressType === 'DF') this.cargandoLocalidadesFiscal = false;
      if (addressType === 'DC') this.cargandoLocalidadesComercial = false;
      if (addressType === 'REP') this.cargandoLocalidadesRepresentante = false;
      return;
    }

    if (addressType === 'DF') this.cargandoLocalidadesFiscal = true;
    if (addressType === 'DC') this.cargandoLocalidadesComercial = true;
    if (addressType === 'REP') this.cargandoLocalidadesRepresentante = true;

    this.localidadesService.obtenerPorCodigoPostal(cp, true).subscribe({
      next: response => {
        if (control.value.trim() !== cp) return;
        const localidades = [...response];
        if (addressType === 'DF') {
          this.localidadesFiscal = localidades;
          this.cargandoLocalidadesFiscal = false;
          this.precargarLocalidadPorCodigoPostal(localidades[0], 'DF');
        }
        if (addressType === 'DC') {
          this.localidadesComercial = localidades;
          this.cargandoLocalidadesComercial = false;
          this.precargarLocalidadPorCodigoPostal(localidades[0], 'DC');
        }
        if (addressType === 'REP') {
          this.localidadesRepresentante = localidades;
          this.cargandoLocalidadesRepresentante = false;
          this.precargarLocalidadPorCodigoPostal(localidades[0], 'REP');
        }
        this.cdr.detectChanges();
      },
      error: error => {
        if (control.value.trim() !== cp) return;
        const mensaje = this.extraerMensajeErrorHttp(error);
        if (mensaje) {
          control.setErrors({ ...control.errors, codigoPostalServicio: mensaje });
          control.markAsTouched();
        }
        if (addressType === 'DF') this.localidadesFiscal = [];
        if (addressType === 'DC') this.localidadesComercial = [];
        if (addressType === 'REP') this.localidadesRepresentante = [];
        if (addressType === 'DF') this.cargandoLocalidadesFiscal = false;
        if (addressType === 'DC') this.cargandoLocalidadesComercial = false;
        if (addressType === 'REP') this.cargandoLocalidadesRepresentante = false;
        this.marcarEntidadFederativaNoIdentificada(addressType);
      }
    });
  }

  private precargarLocalidadPorCodigoPostal(localidad: CodigoPostalLocalizacion | undefined, addressType: 'DF' | 'DC' | 'REP'): void {
    if (!localidad) {
      this.marcarEntidadFederativaNoIdentificada(addressType);
      return;
    }

    if (addressType === 'DF') {
      this.datosForm.patchValue({
        colonia: '',
        localidad: localidad.municipio || '',
        municipio: localidad.municipio || '',
        entidadFederativa: this.entidadFederativaDesdeLocalidad(localidad),
        locationID: '',
      }, { emitEvent: false });
      return;
    }

    if (addressType === 'REP') {
      this.datosForm.patchValue({
        coloniaRepresentante: '',
        municipioRepresentante: localidad.municipio || '',
        estadoRepresentante: this.entidadFederativaDesdeLocalidad(localidad),
        locationIDRepresentante: '',
      }, { emitEvent: false });
      return;
    }

    this.datosForm.patchValue({
      coloniaComercial: '',
      localidadComercial: localidad.municipio || '',
      municipioComercial: localidad.municipio || '',
      entidadFederativaComercial: this.entidadFederativaDesdeLocalidad(localidad),
      locationIDComercial: '',
    }, { emitEvent: false });
  }

  private marcarEntidadFederativaNoIdentificada(addressType: 'DF' | 'DC' | 'REP'): void {
    if (addressType === 'DF') {
      this.datosForm.patchValue({ entidadFederativa: this.entidadFederativaNoIdentificada }, { emitEvent: false });
      return;
    }

    if (addressType === 'DC') {
      this.datosForm.patchValue({ entidadFederativaComercial: this.entidadFederativaNoIdentificada }, { emitEvent: false });
    }
  }

  private entidadFederativaDesdeLocalidad(localidad: CodigoPostalLocalizacion): string {
    const estado = `${localidad.estado ?? localidad.federativeEntity ?? ''}`.trim();
    return estado && !/no es encontrad[ao]/i.test(estado) ? estado : this.entidadFederativaNoIdentificada;
  }

  seleccionarLocalidad(idLocalidad: string, addressType: 'DF' | 'DC' | 'REP'): void {
    const localidades = addressType === 'DF'
      ? this.localidadesFiscal
      : addressType === 'DC'
        ? this.localidadesComercial
        : this.localidadesRepresentante;
    const localidad = localidades.find(item => item.idLocalidad === idLocalidad);
    if (!localidad) return;

    if (addressType === 'DF') {
      this.datosForm.patchValue({
        colonia: localidad.colonia || '',
        localidad: localidad.colonia || '',
        municipio: localidad.municipio || '',
        entidadFederativa: this.entidadFederativaDesdeLocalidad(localidad),
        locationID: localidad.idLocalidad || '',
      });
      return;
    }

    if (addressType === 'REP') {
      this.datosForm.patchValue({
        coloniaRepresentante: localidad.colonia || '',
        municipioRepresentante: localidad.municipio || '',
        estadoRepresentante: this.entidadFederativaDesdeLocalidad(localidad),
        locationIDRepresentante: localidad.idLocalidad || '',
      });
      return;
    }

    this.datosForm.patchValue({
      coloniaComercial: localidad.colonia || '',
      localidadComercial: localidad.colonia || '',
      municipioComercial: localidad.municipio || '',
      entidadFederativaComercial: this.entidadFederativaDesdeLocalidad(localidad),
      locationIDComercial: localidad.idLocalidad || '',
    });
  }

  // ── Getters ──────────────────────────────────────────────────────────────────
  get progresoWizard(): number {
    const progreso = this.calcularProgresoPreregistro();
    return Math.min(100, Math.max(0, progreso));
  }

  get documentosVisibles(): DocumentoRequerido[] {
    const nivel = this.comercioForm.getRawValue().nivel;
    const tipo = this.comercioForm.getRawValue().tipoComercio;
    const tipoEfectivo = ['Referenciador', 'Comisionista'].includes(nivel) ? nivel : tipo;
    const reglas = this.obtenerReglasDocumentos(tipoEfectivo, this.datosForm.controls.tipoPersona.value);
    const documentosGuardados = this.documentosPorNodo[this.nodoFuenteDocumentosActualId()] ?? {};

    return reglas
      .map((regla): DocumentoRequerido | undefined => {
        const documento = this.documentoDesdeRegla(regla, tipoEfectivo, this.datosForm.controls.tipoPersona.value);
        if (!documento) return undefined;
        const guardado = documentosGuardados[documento.numero];
        return {
          ...documento,
          archivo: guardado?.archivo,
          archivoNombre: guardado?.archivoNombre,
        };
      })
      .filter((documento): documento is DocumentoRequerido => !!documento);
  }

  get mostrarMismaDocumentacionEntidad(): boolean {
    const nodo = this.buscarNodoArbol(this.nodoDocumentosActualId());
    return !['sucursales-multiples', 'auditor-unico'].includes(this.tipoNegocioSeleccionado?.id || '')
      && nodo?.nivel === 'sucursal'
      && this.puedeUsarDocumentacionEntidad(nodo.id);
  }

  get mismaDocumentacionEntidadActiva(): boolean {
    const nodoId = this.nodoDocumentosActualId();
    return !!this.documentosSucursalMismaEntidad[nodoId] && this.puedeUsarDocumentacionEntidad(nodoId);
  }

  private padreAgrupadorExento(nodoId: string, tipo?: string): boolean {
    const root = this.arbolNegocioWizard[0];
    const comercio = this.obtenerComercioPorNodo()[nodoId];
    const nombre = tipo ?? comercio?.tipoComercio ?? (this.arbolNegocioForm.controls.nodoSeleccionado.value === nodoId ? this.comercioForm.controls.tipoComercio.value : '');
    return root?.id === nodoId && root.nivel === 'entidad'
      && ['Entidad Agrupadora con auditor', 'Entidad Agrupadora con supervisor'].includes(nombre);
  }
  private transicionDocumentalConfirmada = false;

  private obtenerReglasDocumentos(tipoComercio: string, tipoPersona: unknown, nodoId = this.nodoDocumentosActualId()): ReglaDocumento[] {
    if (this.padreAgrupadorExento(nodoId, tipoComercio)) return [];
    const tipoPersonaNormalizada = this.tipoPersonaPayload(tipoPersona);
    if (['Empresa Agrupadora', 'Entidad Agrupadora', 'Entidad Agrupadora con auditor', 'Entidad Agrupadora con supervisor'].includes(tipoComercio)) {
      if (tipoPersonaNormalizada === 'PF') {
        return this.documentosPorTipoComercio['Persona Física'] ?? [];
      }

      return this.documentosPorTipoComercio[tipoComercio] ?? this.documentosPorTipoComercio['Empresa Grupo'] ?? [];
    }
    if (['Empresa Grupo', 'Sucursales de Grupo'].includes(tipoComercio) && tipoPersonaNormalizada === 'PF') {
      return this.documentosPorTipoComercio['Persona Física'] ?? [];
    }
    if (tipoComercio === 'Sucursales Únicas' && tipoPersonaNormalizada === 'PF') {
      return this.documentosPorTipoComercio['Sucursal Persona Física'] ?? [];
    }
    return this.documentosPorTipoComercio[tipoComercio] ?? [];
  }

  private documentoDesdeRegla(regla: ReglaDocumento, tipoComercio: string, tipoPersona: unknown): DocumentoRequerido | undefined {
    const documento = this.documentos.find(d => d.numero === regla.numero);
    if (!documento) return undefined;
    const tipoPersonaNormalizada = this.tipoPersonaPayload(tipoPersona);
    const nombre = tipoPersonaNormalizada === 'PF'
      && ['Empresa Grupo', 'Sucursales de Grupo', 'Persona Física', 'Sucursal Persona Física', 'Sucursales Únicas'].includes(tipoComercio)
      && regla.numero === 3
        ? 'Identificación Oficial'
        : documento.nombre;
    const obligatorio = tipoPersonaNormalizada === 'PM' && regla.numero === 10
      ? true
      : regla.obligatorio;

    return { ...documento, nombre, obligatorio };
  }


  get camposDatosGenerales(): string[] {
    const tipo = this.comercioForm.getRawValue().tipoComercio;
    const nivel = this.comercioForm.getRawValue().nivel;
    const esSinTipo = ['Referenciador', 'Comisionista'].includes(nivel);
    const campos = this.datosGeneralesPorTipo[esSinTipo ? nivel : tipo] ?? [];
    if (campos.length === 0) return campos;
    const esRegistroPersonaFisica = this.datosForm.controls.tipoPersona.value === 'PF' || tipo === 'Persona Física';
    const camposContactoPersona = this.mostrarRepresentante || campos.includes('tipoPersona') || esRegistroPersonaFisica
      ? []
      : ['correo', 'telefono'];
    return Array.from(new Set([...campos, ...camposContactoPersona]));
  }

  get pasoGeneralesDebeSaltarse(): boolean {
    return this.camposDatosGenerales.length === 0;
  }

  get pasosVisibles() {
    return this.pasos.filter(paso =>
      (paso.numero !== 2 || !this.pasoGeneralesDebeSaltarse) &&
      (paso.numero !== 3 || this.mostrarPasoAccesos) &&
      (paso.numero !== 4 || this.mostrarCuentaLiquidacion) &&
      (paso.numero !== 5 || this.mostrarPasoDocumentos)
    );
  }

  get mostrarPasoAccesos(): boolean { return false; } // Temporal: se omite Accesos/TPV del flujo.
  get mostrarAdminTotal(): boolean { return this.modoReservaActual !== 'COMPLETO'; }
  get mostrarPerfilReserva(): boolean { return this.modoReservaActual !== 'NINGUNO'; }
  get mostrarReservaSplit(): boolean { return this.modoReservaActual === 'TRANSACCIONAL'; }
  get mostrarPinSupervisor(): boolean { return this.accesosForm.controls.tieneSupervisor.value === 'si'; }
  get mostrarCuentaLiquidacion(): boolean { return false; }
  get mostrarPasoDocumentos(): boolean { return this.documentosVisibles.length > 0; }
  get pasoDocumentosAnterior(): PasoWizard {
    if (this.mostrarCuentaLiquidacion) return 4;
    if (this.mostrarPasoAccesos) return 3;
    return this.pasoGeneralesDebeSaltarse ? 1 : 2;
  }
  get mostrarBeneficiarioIgualComercio(): boolean { return !this.pasoGeneralesDebeSaltarse; }
  get esComercioUnico(): boolean { return this.tipoNegocioSeleccionado?.id === 'comercio-unico'; }
  get mostrarMismaInfoAccesoDatos(): boolean {
    return this.datosForm.controls.tipoPersona.value === 'PF'
      && this.camposDatosGenerales.includes('nombre')
      && this.camposDatosGenerales.includes('apellidoPaterno')
      && this.camposDatosGenerales.includes('apellidoMaterno');
  }
  get bloquearNivelComercio(): boolean { return !!this.tipoNegocioSeleccionado || this.contextoComercio === 'caja'; }
  get bloquearTipoComercio(): boolean {
    return this.esComercioUnico
      || this.tiposComercio.length === 1;
  }
  get nivelesComercioVisibles(): string[] {
    const nivelActual = this.comercioForm.controls.nivel.value;
    return this.bloquearNivelComercio && nivelActual ? [nivelActual] : this.niveles;
  }
  get mostrarInfoFiscalEntidadSucursal(): boolean {
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    return !this.esComercioUnico && nodo?.nivel === 'sucursal' && !!this.buscarEntidadPadre(nodo.id);
  }

get bloquearTipoPersonaSucursal(): boolean {
  return !!this.tipoPersonaForzadaPorTexto(this.tipoComercioDescripcionActual);
}

  get mostrarContactoAccesoDescripcion(): boolean {
    return this.nivelComercioActual === this.nivelContactoAccesoActual;
  }
  private get esSucursalPaqueteSucursalesMultiples(): boolean {
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    return this.tipoNegocioSeleccionado?.id === 'sucursales-multiples'
      && nodo?.nivel === 'sucursal'
      && !!this.buscarEntidadPadre(nodo.id);
  }
  get ocultarContactoPersonaMoralDescripcion(): boolean {
    const tipoComercio = this.tipoComercioDescripcionActual;
    return ['Empresa Holding', 'Empresa Grupo', 'Sucursales de Grupo'].includes(tipoComercio);
  }
  private get nivelComercioActual(): string {
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    return nodo ? this.nivelClientePorNodo(nodo) : this.comercioForm.getRawValue().nivel;
  }
  private get nivelContactoAccesoActual(): string {
    const paqueteId = this.tipoNegocioSeleccionado?.id || this.buscarTipoNegocioDesdeComercio()?.id || '';
    return this.nivelContactoAccesoPorPaquete[paqueteId] || this.comercioForm.getRawValue().nivel;
  }
  private get tipoComercioDescripcionActual(): string {
    return this.valorTexto(this.comercioForm.getRawValue().tipoComercio) || this.tipoComercioEfectivoActual();
  }
  get mostrarCheckMismoDomicilio(): boolean {
    const nodoActual = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    if (nodoActual?.nivel !== 'sucursal') return true;
    if (this.datosForm.controls.mismoDomicilio.value) return true;

    const entidadActual = this.buscarEntidadPadre(nodoActual.id);
    const datosPorSucursal = this.obtenerDatosPorSucursal();
    return !Object.entries(datosPorSucursal).some(([nodoId, datos]) => {
      const nodo = this.buscarNodoArbol(nodoId);
      const entidadNodo = nodo ? this.buscarEntidadPadre(nodo.id) : undefined;
      return nodo?.nivel === 'sucursal'
        && nodoId !== nodoActual.id
        && entidadNodo?.id === entidadActual?.id
        && datos['mismoDomicilio'] === true;
    });
  }
  get pasoActualLabel(): string { return this.pasos[this.pasoActual - 1]?.titulo ?? 'Validación'; }
  get documentosCargados(): number { return this.documentosVisibles.filter(d => !!(d.archivo || d.archivoNombre)).length; }
  get documentosPendientes(): number { return this.documentosVisibles.filter(d => d.obligatorio && !d.archivo && !d.archivoNombre).length; }
  get mostrarArbolWizard(): boolean { return this.requiereArbolNegocio(); }
  get textoBotonDocumentos(): string {
    return this.prospectoCreado ? 'Guardar y continuar' : 'Continuar';
  }
  get ubicacionArbolSeleccionada(): string {
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    if (this.buscarNodoArbol(nodoId)?.nivel === 'caja') return this.buscarNodoArbol(nodoId)!.ruta;
    return this.formatearRutaNodoDesdeDatos(nodoId)
      || this.buscarNodoArbol(nodoId)?.ruta
      || this.arbolNegocioForm.controls.ubicacionSeleccionada.value;
  }
  get nombreCajaSeleccionada(): string {
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value;
    const nodo = this.buscarNodoArbol(nodoId);
    return nodo?.nivel === 'caja' ? nodo.nombre : '';
  }
  get nivelArbolSeleccionado(): string { return this.arbolNegocioForm.controls.nivelSeleccionado.value; }
  get configuracionArbol(): ConfiguracionArbolNegocio {
    const id = this.tipoNegocioSeleccionado?.id;
    if (id === 'empresa-holding') {
      return { nivelPadre: 'Sub Afiliado', mostrarEntidades: true, mostrarSucursales: true, mostrarCajas: true, entidadesBase: 1, sucursalesBase: 1, cajasBase: 1 };
    }
    if (id === 'sucursales-multiples') {
      return { nivelPadre: 'Entidad', mostrarEntidades: false, mostrarSucursales: true, mostrarCajas: true, entidadesBase: 1, sucursalesBase: 1, cajasBase: 1 };
    }
    if (id === 'auditor-unico') {
      return { nivelPadre: 'Entidad', mostrarEntidades: false, mostrarSucursales: true, mostrarCajas: true, entidadesBase: 1, sucursalesBase: 1, cajasBase: 1 };
    }
    return { nivelPadre: 'Sucursal', mostrarEntidades: false, mostrarSucursales: false, mostrarCajas: true, entidadesBase: 1, sucursalesBase: 1, cajasBase: 1 };
  }
  get nombreNivelPadreArbol(): string { return this.nombreNodoArbol('nivel-padre', this.configuracionArbol.nivelPadre); }
  get nombreSucursalesArbol(): string { return this.nombreNodoArbol('sucursales', 'Sucursal'); }
  get mostrarCarpetaSucursales(): boolean { return this.nombreNivelPadreArbol.toLowerCase() !== 'sucursal'; }
  get detalleUbicacionArbolSeleccionada(): string {
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    const datos = this.obtenerDatosPorSucursal()[nodoId];
    if (!datos) return '';
    return `${datos['direccionComercial'] || [
      datos['tipoVialidadComercial'],
      datos['nombreVialidadComercial'],
      datos['numeroExteriorComercial'],
      datos['numeroInteriorComercial'],
      datos['coloniaComercial'],
      datos['localidadComercial'],
      datos['municipioComercial'],
      datos['entidadFederativaComercial'],
    ].filter(Boolean).join(', ') || ''}`.trim();
  }

  get arbolNegocioWizard(): NodoArbolNegocio[] {
    if (this.contextoAlta) return this.contextoAlta.arbol;
    if (this.arbolRegistrado) {
      const nombres = this.obtenerNombresArbol();
      const datos = this.obtenerDatosPorSucursal();
      const actualizar = (nodes: NodoArbolNegocio[], padre?: NodoArbolNegocio, rutaPadre = ''): NodoArbolNegocio[] => nodes.map((node, index) => {
        const nombreSucursal = padre ? String(datos[padre.id]?.['nombreComercial'] || datos[padre.id]?.['razonSocial'] || padre.nombre).trim() : '';
        const automatico = node.nivel === 'caja' && /^caja \d+$/i.test(node.nombre);
        const nombre = nombres[node.id] || (automatico ? `CAJA ${nombreSucursal} ${this.formatearNumero(index + 1)}` : node.nombre);
        const ruta = [rutaPadre, nombre].filter(Boolean).join(' > ');
        return { ...node, nombre, ruta, hijos: actualizar(node.hijos || [], { ...node, nombre }, ruta) };
      });
      return actualizar(this.arbolRegistrado);
    }
    const config = this.configuracionArbol;
    if (config.nivelPadre === 'Sub Afiliado') {
      const entidades = this.numeroEntero(this.arbolNegocioForm.controls.numeroEntidades.value, 1);
      return [{
        id: 'sub-afiliado-1',
        nombre: this.nombreNodoArbol('sub-afiliado-1', 'Sub Afiliado 01'),
        nivel: 'sub-afiliado',
        ruta: this.nombreNodoArbol('sub-afiliado-1', 'Sub Afiliado 01'),
        hijos: Array.from({ length: entidades }, (_, entidadIndex) => this.crearEntidadArbol(entidadIndex, `sub-afiliado-1`)),
      }];
    }

    if (config.nivelPadre === 'Entidad') {
      const entidades = config.mostrarEntidades
        ? this.numeroEntero(this.arbolNegocioForm.controls.numeroEntidades.value, 1)
        : 1;
      return Array.from({ length: entidades }, (_, entidadIndex) => this.crearEntidadArbol(entidadIndex));
    }

    const sucursales = this.numeroEntero(this.arbolNegocioForm.controls.numeroSucursales.value, 1);
    return Array.from({ length: sucursales }, (_, sucursalIndex) => {
      return this.crearSucursalArbol(sucursalIndex);
    });
  }

  // ── Navegación ───────────────────────────────────────────────────────────────
  irAlPaso(paso: number): void {
    if (this.enviandoPreRegistro || (this.altaIntentada && [0, 6, 7].includes(paso))) return;
    this.guardarCapturaNodoActual();
    if (paso === 3 && !this.mostrarPasoAccesos) {
      paso = this.mostrarCuentaLiquidacion ? 4 : this.mostrarPasoDocumentos ? 5 : 2;
    }
    if (paso === 5) {
      this.cargarDocumentosNodo(this.nodoDocumentosActualId());
    }
    this.pasoActual = paso as PasoWizard;
    this.registroTerminado = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  abrirPaso(paso: number): void {
    if (!this.puedeAbrirPaso(paso)) return;
    this.irAlPaso(paso);
  }

  volver(paso: PasoWizard): void { this.irAlPaso(paso); }
  esPasoCompletado(paso: number): boolean {
    return this.pasosCompletados.has(paso) && this.pasoTieneDatosValidos(paso);
  }

  private formularioCompleto(form: typeof this.datosForm | typeof this.comercioForm | typeof this.accesosForm | typeof this.liquidacionForm): boolean {
    return form.valid && Object.values(form.controls).every(control =>
      control.disabled || !control.hasValidator(Validators.required)
      || typeof control.value !== 'string'
      || control.value.trim().length > 0
    );
  }

  private pasoTieneDatosValidos(paso: number): boolean {
    const descripcionCompleta = this.formularioCompleto(this.comercioForm)
      && (!this.mostrarContactoAccesoDescripcion
        || ['correo', 'telefono'].every(campo => this.datosForm.get(campo)?.valid
          && String(this.datosForm.get(campo)?.value || '').trim().length > 0));
    if (!descripcionCompleta) return false;
    switch (paso) {
      case 1: return true;
      case 2: return this.pasoGeneralesDebeSaltarse || this.formularioCompleto(this.datosForm);
      case 3: return !this.mostrarPasoAccesos || this.formularioCompleto(this.accesosForm);
      case 4: return !this.mostrarCuentaLiquidacion || this.formularioCompleto(this.liquidacionForm);
      case 5: return !this.mostrarPasoDocumentos || this.documentosVisibles
        .filter(documento => documento.obligatorio)
        .every(documento => !!documento.archivo || !!documento.archivoNombre?.trim());
      default: return this.pasosCompletados.has(paso);
    }
  }

  private nodoActualTieneDatosCompletos(): boolean {
    return this.pasosVisibles.every(paso => this.pasoTieneDatosValidos(paso.numero));
  }
  puedeAbrirPaso(paso: number): boolean {
    if (this.enviandoPreRegistro) return false;
    if (this.prospectoCreado && paso >= 1 && paso <= 5) return true;
    if (paso === this.pasoActual || this.esPasoCompletado(paso)) return true;
    const actual = this.pasosVisibles.findIndex(p => p.numero === this.pasoActual);
    const destino = this.pasosVisibles.findIndex(p => p.numero === paso);
    return actual >= 0 && destino >= 0 && destino < actual;
  }
  private marcarPasoCompletado(paso: number): void { this.pasosCompletados.add(paso); }

  seleccionarNodoArbol(nodo: NodoArbolNegocio): void {
    if (this.enviandoPreRegistro) return;
    this.guardarCapturaNodoActual();
    this.guardarComercioNodoActual();

    this.arbolNegocioForm.patchValue({
      ubicacionSeleccionada: nodo.ruta,
      nivelSeleccionado: nodo.nivel,
      nodoSeleccionado: nodo.id,
    });

    this.aplicarComercioPorNodo(nodo);
    this.cargarCapturaNodoCompleta(nodo.id);
    this.comercioForm.markAsPristine();
    this.datosForm.markAsPristine();
    this.restaurarAvanceNodo(nodo);

    this.guardarBorradorSilencioso();
  }

  private aplicarComercioPorNodo(nodo: NodoArbolNegocio): void {
    const nivel = this.nivelClientePorNodo(nodo);
    const guardado = this.obtenerComercioPorNodo()[nodo.id];
    const comercioGuardado = !this.prospectoCreado && nodo.nivel === 'sucursal' && !this.tiposElegidosPorNodo.has(nodo.id)
      ? undefined : guardado;
    this.contextoComercio = nodo.nivel === 'caja' ? 'caja' : 'paquete';
    const tipoForzado = this.tipoComercioForzadoPorEntidad(nodo);
    this.tiposComercio = tipoForzado
      ? [tipoForzado]
      : this.esComercioUnico
      ? [this.tipoComercioAutomaticoPorNodo(nodo)]
      : this.filtrarTiposComercioPorPaquete(nivel, this.tiposComercioPorNivel[nivel] ?? []);
    this.cargarTiposComercioCatalogo(nivel);
    this.comercioForm.patchValue({
      nivel,
      tipoComercio: tipoForzado
        || comercioGuardado?.tipoComercio
        || this.tipoComercioAutomaticoPorNodo(nodo),
      tipoComercioId: comercioGuardado?.tipoComercioId
        || this.typeOfBusinessPayload(nodo.id, tipoForzado || comercioGuardado?.tipoComercio || this.tipoComercioAutomaticoPorNodo(nodo)),
    }, { emitEvent: false });
    this.comercioForm.controls.tipoComercio.setValidators([Validators.required]);
    this.comercioForm.controls.tipoComercio.updateValueAndValidity({ emitEvent: false });
    this.actualizarValidadoresDatos();
    if (this.esDescripcionComercioAutomatica(nodo)) {
      this.guardarComercioNodoActual();
      this.pasosCompletados.add(1);
    } else {
      this.pasosCompletados.delete(1);
    }
    this.pasosCompletados.delete(2);
    this.pasosCompletados.delete(3);
    this.pasosCompletados.delete(5);
    this.pasoActual = this.esDescripcionComercioAutomatica(nodo) ? 2 : 1;
  }

  private restaurarAvanceNodo(nodo: NodoArbolNegocio): void {
    // Los formularios ya contienen la captura y validadores del nodo seleccionado.
    // No reutilizar marcas de otro nodo ni inferir validez por la existencia de un borrador.
    for (const paso of [1, 2, 3, 4, 5]) {
      if (this.pasoTieneDatosValidos(paso)) this.pasosCompletados.add(paso);
      else this.pasosCompletados.delete(paso);
    }

    this.marcarNodoCompletado(nodo.id);
    if (this.nodoActualTieneDatosCompletos()) {
      this.irAlPaso(this.ultimoPasoVisible());
      return;
    }

    const siguientePaso = this.pasosVisibles.find(paso => !this.pasosCompletados.has(paso.numero))?.numero ?? this.ultimoPasoVisible();
    this.irAlPaso(siguientePaso);
  }

  esNodoArbolSeleccionado(nodo: NodoArbolNegocio): boolean {
    return this.arbolNegocioForm.controls.nodoSeleccionado.value === nodo.id;
  }

  cambiarCajasSucursal(sucursalId: string, cambio: number, totalActual?: number): void {
    const cajas = this.obtenerCajasPorSucursal();
    cajas[sucursalId] = Math.max(1, (totalActual ?? cajas[sucursalId] ?? 1) + cambio);
    this.guardarCajasPorSucursal(cajas);
    this.guardarBorradorSilencioso();
  }

  cambiarSucursalesEntidad(indiceEntidad: number, cambio: number): void {
    const sucursales = this.obtenerSucursalesPorEntidad();
    sucursales[indiceEntidad] = Math.max(1, (sucursales[indiceEntidad] ?? 1) + cambio);
    this.guardarSucursalesPorEntidad(sucursales);
    this.guardarBorradorSilencioso();
  }

  alternarNodoArbol(id: string): void {
    const colapsados = new Set(this.obtenerNodosColapsados());
    if (colapsados.has(id)) {
      colapsados.delete(id);
    } else {
      colapsados.add(id);
    }
    this.arbolNegocioForm.controls.nodosColapsados.setValue(JSON.stringify([...colapsados]), { emitEvent: false });
    this.guardarBorradorSilencioso();
  }

  nodoArbolExpandido(id: string): boolean {
    return !this.obtenerNodosColapsados().includes(id);
  }

  renombrarNodoArbol(id: string, evento: Event | string): void {
    const nombre = (typeof evento === 'string' ? evento : (evento.target as HTMLInputElement).value).trim();
    if (!nombre) return;
    const nombres = this.obtenerNombresArbol();
    nombres[id] = nombre;
    this.arbolNegocioForm.controls.nombresArbol.setValue(JSON.stringify(nombres), { emitEvent: false });
    const seleccionado = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    if (seleccionado) {
      this.arbolNegocioForm.controls.ubicacionSeleccionada.setValue(seleccionado.ruta, { emitEvent: false });
    }
    this.guardarBorradorSilencioso();
  }

  // ── Continuar ─────────────────────────────────────────────────────────────────
  continuarAfiliacion(): void {
   if (this.validandoAfiliacion || this.enviandoPreRegistro) return;
    this.errorAfiliacion = '';
    if (this.afiliacionForm.invalid) { this.afiliacionForm.markAllAsTouched(); return; }
    if (this.comprobanteAfiliacionVigente()) {
      this.continuarTrasValidarAfiliacion();
      return;
    }
    if (Date.now() < this.proximaValidacionPermitida) {
      this.errorAfiliacion = this.mensajeLimiteValidaciones();
      return;
    }

    this.invalidarComprobanteAfiliacion();
    const affiliationNumber = this.afiliacionForm.controls.afiliacion.value;
    const version = this.versionAfiliacion;
    this.validandoAfiliacion = true;
    this.validarAfiliacionService.validarParaPreregistro(affiliationNumber)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: response => {
          this.validandoAfiliacion = false;
          if (version !== this.versionAfiliacion) return;
          if (response?.success !== true) {
            this.errorAfiliacion = response?.error?.message || response?.message || 'No fue posible validar el número de afiliación.';
            return;
          }
          if (typeof response.comprobante !== 'string' || !/^[0-9a-f]{64}$/.test(response.comprobante)) {
            this.errorAfiliacion = 'El BFF no devolvió un comprobante válido. Vuelve a validar la afiliación.';
            return;
          }
          this.comprobanteAfiliacion = response.comprobante;
          this.afiliacionValidada = affiliationNumber;
          if (!this.comprobanteAfiliacionVigente()) {
            this.solicitarNuevaValidacionAfiliacion();
            return;
          }
          this.continuarTrasValidarAfiliacion();
        },
        error: error => {
          this.validandoAfiliacion = false;
          if (error instanceof HttpErrorResponse && error.status === 429) {
            const retryAfter = error.headers.get('Retry-After');
            const segundos = retryAfter !== null && /^[0-9]+$/.test(retryAfter) ? Number(retryAfter) : NaN;
            const fecha = retryAfter ? Date.parse(retryAfter) : NaN;
            // Sin Retry-After se aplica una pausa local de 60 s, nunca un reintento automático.
            this.proximaValidacionPermitida = Number.isFinite(segundos)
              ? Date.now() + Math.max(1, segundos) * 1000
              : Number.isFinite(fecha) && fecha > Date.now() ? fecha : Date.now() + 60_000;
          }
          if (version !== this.versionAfiliacion) return;
          this.errorAfiliacion = error instanceof HttpErrorResponse && error.status === 429
            ? this.mensajeLimiteValidaciones()
            : error instanceof HttpErrorResponse && error.status === 404
              ? 'El servicio de afiliación no está disponible en este dominio (HTTP 404). Sigue pendiente habilitar el acceso público a /preregistro/validar.'
              : error instanceof HttpErrorResponse && error.status === 0
                ? 'No se pudo conectar con el servicio de afiliación. Revisa tu conexión y vuelve a validar.'
                : error instanceof HttpErrorResponse && error.status >= 500
                  ? 'El servicio de validación de afiliación no está disponible temporalmente. Intenta nuevamente en unos momentos.'
                  : error instanceof HttpErrorResponse && error.status === 422 && error.error?.code === 'AFILIACION_REJECTED'
                    ? error.error.message || 'El proveedor rechazó la validación de la afiliación. Revisa el número e intenta nuevamente.'
                    : 'No fue posible validar la afiliación. Revisa el número e intenta validarlo nuevamente.';
        },
      });
  }

  private continuarTrasValidarAfiliacion(): void {
    this.guardarBorradorSilencioso();
    this.irAlPaso(this.arbolNegocioForm.controls.nodoSeleccionado.value ? this.ultimoPasoVisible() : 6);
  }

  private invalidarComprobanteAfiliacion(): void {
    this.versionAfiliacion++;
    this.referrerNodeId = null;
    this.comprobanteAfiliacion = '';
    this.afiliacionValidada = '';
  }

  private comprobanteAfiliacionVigente(): boolean {
    return typeof this.comprobanteAfiliacion === 'string'
      && /^[0-9a-f]{64}$/.test(this.comprobanteAfiliacion)
      && this.afiliacionValidada === this.afiliacionForm.controls.afiliacion.value;
  }

  private solicitarNuevaValidacionAfiliacion(): void {
    this.invalidarComprobanteAfiliacion();
    this.enviandoPreRegistro = false;
    this.errorAfiliacion = 'El comprobante de afiliación es inválido o no está disponible. Vuelve a validar la afiliación antes de enviar; tu captura se conserva.';
    this.irAlPaso(0);
  }

  private mensajeLimiteValidaciones(): string {
    const segundos = Math.max(1, Math.ceil((this.proximaValidacionPermitida - Date.now()) / 1000));
    return `Se alcanzó el límite de intentos. Espera ${segundos} segundos antes de volver a validar la afiliación.`;
  }

  seleccionarTipoNegocio(tipo: TipoNegocio): void {
    if (this.altaIntentada || this.enviandoPreRegistro) return;
    this.tipoNegocioSeleccionado = tipo;
    this.contextoComercio = 'paquete';
    this.comercioForm.patchValue({
      nivel: tipo.nivel,
      tipoComercio: tipo.tipoComercio,
      tipoComercioId: this.typeOfBusinessPayload('', tipo.tipoComercio),
    }, { emitEvent: false });
    this.tiposComercio = tipo.id === 'comercio-unico'
      ? [tipo.tipoComercio]
      : this.filtrarTiposComercioPorPaquete(tipo.nivel, this.tiposComercioPorNivel[tipo.nivel] ?? []);
    if (this.requiereArbolNegocio(tipo)) {
      this.configurarArbolPorTipo(tipo);
      this.arbolNegocioForm.patchValue({
        numeroEntidades: this.arbolNegocioForm.controls.numeroEntidades.value || '1',
        numeroSucursales: this.arbolNegocioForm.controls.numeroSucursales.value || '1',
        numeroCajas: this.arbolNegocioForm.controls.numeroCajas.value || '1',
        cajasPorSucursal: this.arbolNegocioForm.controls.cajasPorSucursal.value,
      });
      this.guardarBorradorSilencioso();
      if (!this.requierePantallaArbolNegocio(tipo)) {
        const primerNodo = this.primerNodoCapturableArbol();
        this.arbolNegocioForm.patchValue({
          ubicacionSeleccionada: primerNodo?.ruta || 'Sucursal 01',
          nivelSeleccionado: primerNodo?.nivel || 'sucursal',
          nodoSeleccionado: primerNodo?.id || 'sucursal-1',
        }, { emitEvent: false });
        if (primerNodo) this.aplicarComercioPorNodo(primerNodo);
        if (primerNodo) this.cargarDatosSucursal(primerNodo.id);
        if (this.camposDatosGenerales.includes('tipoPersona')) {
          this.pasosCompletados.delete(1);
          this.guardarBorradorSilencioso();
          this.irAlPaso(1);
          return;
        }
        this.guardarComercioAutomaticoComercioUnico();
        this.marcarPasoCompletado(1);
        this.guardarBorradorSilencioso();
        this.irAlPaso(2);
        return;
      }
      this.irAlPaso(7);
      return;
    }
    this.continuarComercio();
  }

  continuarArbolNegocio(): void {
    this.arbolNegocioForm.markAllAsTouched();
    if (this.arbolNegocioForm.invalid) return;
    this.sincronizarCajasPorSucursal();
    if (!this.arbolNegocioForm.controls.ubicacionSeleccionada.value) {
      const primerNodo = this.primerNodoCapturableArbol();
      this.arbolNegocioForm.patchValue({
        ubicacionSeleccionada: primerNodo?.ruta || 'Sucursal 01',
        nivelSeleccionado: primerNodo?.nivel || 'sucursal',
        nodoSeleccionado: primerNodo?.id || 'sucursal-1',
      });
      if (primerNodo) this.cargarCapturaNodo(primerNodo.id);
    }
    this.precargarTiposComercioArbol();
    this.accesosForm.controls.cajasTPV.setValue(String(Math.max(...Object.values(this.obtenerCajasPorSucursal()))));
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value) || this.primerNodoCapturableArbol();
    if (nodo) this.aplicarComercioPorNodo(nodo);
    this.irAlPaso(nodo && this.esDescripcionComercioAutomatica(nodo) ? 2 : 1);
  }

  /* continuarComercio(): void {
     if (this.comercioForm.invalid) { this.comercioForm.markAllAsTouched(); return; }
     this.marcarPasoCompletado(1); this.guardarBorradorSilencioso(); this.irAlPaso(2);
   }*/

  continuarComercio(): void {
    if (this.enviandoPreRegistro) return;
    if (this.comercioForm.invalid) { this.comercioForm.markAllAsTouched(); return; }
    const comercioActual = this.comercioForm.getRawValue();
    const typeOfBusiness = this.typeOfBusinessPayload('', comercioActual.tipoComercio, comercioActual.tipoComercioId);
    if (!typeOfBusiness) {
      return;
    }
    this.guardarComercioNodoActual();
    if (this.camposDatosGenerales.includes('tipoPersona') || this.mostrarContactoAccesoDescripcion) {
      this.guardarDatosSucursalActual();
    }
    this.marcarPasoCompletado(1);
    this.guardarBorradorSilencioso();
    if (this.prospectoCreado && this.pasoGeneralesDebeSaltarse) {
      this.guardarCajaRegistrada();
      return;
    }
    if (this.pasoGeneralesDebeSaltarse) {
      this.marcarPasoCompletado(2); // paso 2 se auto-completa
      this.continuarDesdePasoSinAccesos();
    } else {
      const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
      this.cargarDatosSucursal(nodoId);
      this.irAlPaso(2);
    }
  }

  private guardarCajaRegistrada(): void {
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value;
    const nodo = this.buscarNodoArbol(nodoId);
    if (!nodo || !this.guidsRegistrados[nodoId]) { this.mostrarErrorPreRegistro('Falta la identidad confirmada de la caja.'); return; }
    const datos: Record<string, unknown> = { nameCommerce: nodo.nombre };
    // Only fields actually captured for the box; do not copy fiscal data from its parent.
    for (const [field, key] of [['correo', 'email'], ['telefono', 'phoneNumber'], ['nombre', 'name'],
      ['apellidoPaterno', 'paternalSurname'], ['apellidoMaterno', 'maternalSurname']]) {
      const control = this.datosForm.get(field);
      if (control?.enabled && control.value) {
        if (!control.valid) { control.markAsTouched(); return; }
        datos[key] = control.value;
      }
    }
    this.invalidarGuardadoNodo(nodoId);
    this.enviandoPreRegistro = true;
    this.avanceService.actualizar(this.comprobanteAvance, nodoId, datos).subscribe({
      next: response => {
        this.enviandoPreRegistro = false;
        if (response.success !== true) { this.mostrarErrorPreRegistro('El proveedor no confirmó la actualización de la caja.'); return; }
        this.confirmarGuardadoNodo(nodoId);
        this.confirmarAvance('Se actualizó correctamente', nodo.nombre);
        this.marcarPasoCompletado(2);
        this.continuarDesdePasoSinAccesos();
      },
      error: error => { this.enviandoPreRegistro = false; this.mostrarErrorPreRegistro(this.obtenerMensajeErrorPreRegistro(error)); },
    });
  }

  ngOnInit(): void {
    if (this.rutaPreregistro?.snapshot.queryParamMap.get('nuevo') === '1') {
      // Explicit new flow: discard only this browser's previous Preregistro state.
      try {
        sessionStorage.removeItem(this.avanceKey);
        localStorage.removeItem(this.draftKey);
        localStorage.removeItem(this.payloadKey);
      } catch { /* optional browser storage */ }
      this.invalidarComprobanteAfiliacion();
      void this.routerPreregistro?.navigate([], { relativeTo: this.rutaPreregistro,
        queryParams: { nuevo: null }, queryParamsHandling: 'merge', replaceUrl: true });
      return;
    }
    try { this.comprobanteAvance = sessionStorage.getItem(this.avanceKey) || ''; } catch { /* optional browser storage */ }
    if (!this.comprobanteAvance) return;
    this.altaIntentada = true;
    this.cargarBorrador();
    this.recuperarAvance();
  }

  private recuperarAvance(): void {
    this.enviandoPreRegistro = true;
    this.avanceService.consultar(this.comprobanteAvance).subscribe({
      next: response => {
        this.enviandoPreRegistro = false;
        this.aplicarAvance(response);
        if (!response.success) this.mostrarErrorPreRegistro('El alta ya fue enviada, pero faltan identidades confirmadas. No se volverá a crear el prospecto.');
      },
      error: error => {
        this.enviandoPreRegistro = false;
        if (error instanceof HttpErrorResponse && error.status === 410 && error.error?.code === 'PREREGISTRO_SIN_ALTA') {
          // Only the BFF can confirm that this receipt has no reservation or prior creation.
          this.altaIntentada = false;
          this.comprobanteAvance = '';
          this.invalidarComprobanteAfiliacion();
          try { sessionStorage.removeItem(this.avanceKey); } catch { /* optional storage */ }
          this.irAlPaso(0); // Obtain a new receipt through the real affiliation validation.
          return;
        }
        this.mostrarErrorPreRegistro(this.obtenerMensajeErrorPreRegistro(error));
      },
    });
  }

  private aplicarAvance(response: AvancePreregistro): void {
    if (!response.arbol?.length) throw new Error('El BFF no devolvió el árbol registrado.');
    this.arbolRegistrado = response.arbol;
    this.transicionDocumentalConfirmada = response.documentacion?.estado === 'ya-en-30' || (response.documentacion?.estado === 'actualizado' && response.documentacion.idStatus === 30);
    this.guidsRegistrados = response.guidsPorNodo || {};
    this.prospectoCreado = response.comercioCreado === true;
    this.registroTerminado = false;
    const tipoId = response.tipoNegocio === 'individual' ? 'comercio-unico' : response.tipoNegocio;
    this.tipoNegocioSeleccionado = new TiposNegocioComponent().tiposNegocio.find(tipo => tipo.id === tipoId);
    const current = this.arbolNegocioForm.controls.nodoSeleccionado.value;
    const node = this.buscarNodoArbol(current) || response.arbol[0];
    this.seleccionarNodoArbol(node);
    this.irAlPaso(2);
  }

  private tipoSucursalInicial(nodo: NodoArbolNegocio, arbol = this.arbolNegocioWizard): string {
    const paquete = this.tipoNegocioSeleccionado?.id;
    if (paquete === 'comercio-unico' || paquete === 'individual') return 'Sucursales Únicas';
    if (!['sucursales-multiples', 'auditor-unico', 'empresa-holding'].includes(paquete || '')) return '';
    const entidad = this.aplanarArbolNegocio(arbol).find(parent => parent.nivel === 'entidad' && parent.hijos?.some(child => child.id === nodo.id));
    if (!entidad) return '';
    return entidad.hijos!.filter(child => child.nivel === 'sucursal').length === 1 ? 'Sucursales Únicas' : 'Sucursales de Grupo';
  }

  private construirRegistroInicial(): { arbol: NodoArbolNegocio[]; payloadCompleto: PayloadPreRegistro } {
    const arbol = structuredClone(this.arbolNegocioWizard);
    const guardados = this.obtenerComercioPorNodo();
    const capturas = this.obtenerDatosPorSucursal();
    const comercios: NonNullable<PreRegistroComponent['contextoAlta']>['comercios'] = {};
    const recorrer = (nodes: NodoArbolNegocio[]) => nodes.forEach((node, index) => {
      // Use the original POS constructor's default format for the initial creation only.
      if (node.nivel === 'caja') node.nombre = `CAJA ${this.formatearNumero(index + 1)}`;
      else node.nombre = this.valorTexto(capturas[node.id]?.['nombreComercial']) || this.valorTexto(capturas[node.id]?.['razonSocial']) || node.nombre;
      const nivel = this.nivelClientePorNodo(node);
      const catalogo = this.tiposComercioCatalogoPorNivel[nivel] || [];
      const guardado = guardados[node.id];
      const esRaiz = node.id === arbol[0].id;
      let nombre = esRaiz ? guardado?.tipoComercio || this.comercioForm.controls.tipoComercio.value
        : this.tiposElegidosPorNodo.has(node.id) ? guardado?.tipoComercio || '' : '';
      if (node.nivel === 'caja') nombre = 'Cuenta Terminal Pin Rapido';
      else if (!nombre && node.nivel === 'sucursal') nombre = this.tipoSucursalInicial(node, arbol);
      else if (!nombre && node.nivel === 'entidad') nombre = 'Empresa Grupo';
      else if (!nombre && node.nivel === 'sub-afiliado') nombre = 'Empresa Holding';
      const permitido = this.filtrarTiposComercioPorPaquete(nivel, catalogo.map(item => item.nombre)).includes(nombre);
      const tipo = catalogo.find(item => item.nombre === nombre);
      if (!permitido || !tipo || !Number.isSafeInteger(tipo.id) || tipo.id <= 0) {
        throw new Error(`No se pudo resolver el tipo de comercio de ${node.nombre}. Carga el catálogo y selecciona un tipo válido antes de registrar.`);
      }
      comercios[node.id] = { nivel, tipoComercio: nombre, tipoComercioId: tipo.id, afiliacionComisionista: '' };
      recorrer(node.hijos || []);
    });
    recorrer(arbol);
    this.contextoAlta = { arbol, comercios };
    try {
      const payloadCompleto = this.construirPayloadPreRegistro();
      return { arbol, payloadCompleto };
    } finally { this.contextoAlta = null; }
  }

  private datosActualizacion(nodoId: string): Record<string, unknown> {
    const payload = this.construirComercioPayload(nodoId, { usarFormularioActual: false });
    delete payload.poss;
    delete payload.password;
    const nodo = this.buscarNodoArbol(nodoId);
    if (nodo?.nivel === 'caja') { payload.nameCommerce = nodo.nombre; payload.name = nodo.nombre; }
    if (this.prospectoCreado) {
      const datos = this.obtenerDatosPorSucursal()[nodoId] ?? {};
      const idGiro = Number(datos['giroId']);
      if ((datos['descripcionGiro'] || datos['mcc']) && (!Number.isSafeInteger(idGiro) || idGiro <= 0)) {
        throw new Error('Giro pendiente de selección en catálogo');
      }
      payload.idBussinesLine = idGiro || 0;
      payload.activityDescription = this.valorTexto(datos['actividad']);
    }
    return payload;
  }

  continuarDatos(): void {
    if (this.enviandoPreRegistro) return;
    const raiz = this.arbolNegocioWizard[0];
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || raiz?.id;
    if (!this.prospectoCreado && this.altaIntentada) { this.recuperarAvance(); return; }
    if (!this.prospectoCreado && nodoId !== raiz?.id) {
      this.seleccionarNodoArbol(raiz);
      this.irAlPaso(2);
      this.mostrarErrorPreRegistro('Completa los datos obligatorios del primer nodo para guardar el árbol completo.');
      return;
    }
    if (!this.formularioCompleto(this.datosForm)) { this.datosForm.markAllAsTouched(); return; }
    this.guardarDatosSucursalActual();
    this.guardarComercioNodoActual();
    this.guardarBorradorSilencioso();
    let datos: Record<string, unknown>;
    try { datos = this.datosActualizacion(nodoId); }
    catch { this.mostrarErrorPreRegistro('Espera a que se carguen los catálogos del nodo antes de guardar.'); return; }
    if (this.prospectoCreado) {
      if (!this.guidsRegistrados[nodoId]) { this.mostrarErrorPreRegistro('Falta el GUID confirmado de este nodo. No se enviará otra alta.'); return; }
      this.invalidarGuardadoNodo(nodoId);
      this.enviandoPreRegistro = true;
      this.avanceService.actualizar(this.comprobanteAvance, nodoId, datos).subscribe({
        next: response => {
          this.enviandoPreRegistro = false;
          if (response.success !== true) { this.mostrarErrorPreRegistro('El proveedor no confirmó la actualización. Tu captura se conserva.'); return; }
          this.confirmarGuardadoNodo(nodoId);
          this.confirmarAvance('Se actualizó correctamente', String(datos['nameCommerce'] || ''));
          this.avanzarDespuesDeDatos();
        },
        error: error => { this.enviandoPreRegistro = false; this.mostrarErrorPreRegistro(this.obtenerMensajeErrorPreRegistro(error)); },
      });
      return;
    }
    let alta: ReturnType<PreRegistroComponent['construirRegistroInicial']>;
    try { alta = this.construirRegistroInicial(); }
    catch (error) { this.mostrarErrorPreRegistro(error instanceof Error ? error.message : 'Revisa el árbol antes de registrar.'); return; }
    if (!this.comprobanteAfiliacionVigente()) { this.solicitarNuevaValidacionAfiliacion(); return; }
    this.comprobanteAvance = this.comprobanteAfiliacion;
    try { sessionStorage.setItem(this.avanceKey, this.comprobanteAvance); }
    catch { this.mostrarErrorPreRegistro('Habilita el almacenamiento de esta pestaña para conservar el estado del alta.'); return; }
    this.altaIntentada = true;
    this.enviandoPreRegistro = true;
    this.avanceService.crear(this.comprobanteAvance, this.tipoNegocioBff(), alta.arbol, alta.payloadCompleto).subscribe({
      next: response => {
        this.enviandoPreRegistro = false;
        this.aplicarAvance(response);
        if (response.success !== true) { this.mostrarErrorPreRegistro('El registro fue enviado, pero sus identidades aún no están confirmadas.'); return; }
        this.confirmarGuardadoNodo(nodoId);
        this.confirmarAvance('Se registró correctamente', String(datos['nameCommerce'] || ''));
        this.avanzarDespuesDeDatos();
      },
      error: error => {
        this.enviandoPreRegistro = false;
        if (error instanceof HttpErrorResponse && error.error?.altaEnviada === false) {
          this.altaIntentada = false;
          try { sessionStorage.removeItem(this.avanceKey); } catch { /* optional storage */ }
        }
        this.mostrarErrorPreRegistro(this.obtenerMensajeErrorPreRegistro(error));
      },
    });
  }

  private confirmarAvance(titulo: string, nombre: string): void {
    this.resultadoPreRegistroExitoso = true;
    this.errorEnvioPreRegistro = '';
    this.marcarNodoActualCompletado();
    this.tituloResultadoPreRegistro = titulo;
    this.mensajeResultadoPreRegistro = nombre;
    this.mostrarModalResultadoPreRegistro = true;
    this.guardarBorradorSilencioso();
  }

  private confirmarGuardadoNodo(nodoId: string, documentos = false): void {
    const control = documentos ? this.arbolNegocioForm.controls.nodosDocumentosGuardados : this.arbolNegocioForm.controls.nodosGuardados;
    const ids = new Set<string>(JSON.parse(control.value || '[]'));
    ids.add(nodoId);
    if (!documentos) { this.datosForm.markAsPristine(); this.comercioForm.markAsPristine(); }
    control.setValue(JSON.stringify([...ids]), { emitEvent: false });
  }

  private invalidarGuardadoNodo(nodoId: string, documentos = false): void {
    const control = documentos ? this.arbolNegocioForm.controls.nodosDocumentosGuardados : this.arbolNegocioForm.controls.nodosGuardados;
    const ids: string[] = JSON.parse(control.value || '[]');
    control.setValue(JSON.stringify(ids.filter(id => id !== nodoId)), { emitEvent: false });
    this.actualizarNodoCompletado(nodoId, false);
  }

  private guardadoNodoConfirmado(nodoId: string, documentos = false): boolean {
    const control = documentos ? this.arbolNegocioForm.controls.nodosDocumentosGuardados : this.arbolNegocioForm.controls.nodosGuardados;
    try { const ids = JSON.parse(control.value || '[]'); return Array.isArray(ids) && ids.includes(nodoId); }
    catch { return false; }
  }

  private avanzarDespuesDeDatos(): void {
    this.marcarPasoCompletado(2);
    this.guardarBorradorSilencioso();
    if (this.mostrarPasoAccesos) this.irAlPaso(3);
    else if (this.hayDocumentosParaNodoActual()) { this.marcarPasoCompletado(4); this.irAlPaso(5); }
    else this.continuarDesdePasoSinAccesos();
  }

  private hayDocumentosParaNodoActual(): boolean {
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    const comercio = this.obtenerComercioPorNodo()[nodoId] ?? this.comercioForm.getRawValue();
    const tipoComercio = this.tipoComercioPayload(nodoId, comercio.tipoComercio);
    const datos = this.obtenerDatosPorSucursal()[nodoId] ?? this.datosForm.getRawValue();
    const reglas = this.obtenerReglasDocumentos(tipoComercio, datos['tipoPersona'], nodoId);
    return reglas.length > 0;
  }

  alternarInfoFiscalEntidad(usarInfoEntidad: boolean): void {
    this.datosForm.controls.mismaInfoFiscalEntidad.setValue(usarInfoEntidad, { emitEvent: false });
    if (usarInfoEntidad) {
      this.copiarInfoFiscalDesdeEntidad();
    } else {
      this.limpiarInfoFiscalEntidad();
    }
    this.actualizarEstadoInfoFiscalEntidad();
    this.guardarBorradorSilencioso();
  }

  alternarMismaInfoAcceso(usarInfoAcceso: boolean): void {
    this.datosForm.controls.mismaInfoAcceso.setValue(usarInfoAcceso, { emitEvent: false });
    if (usarInfoAcceso) {
      this.datosForm.patchValue({
        nombre: this.datosForm.controls.nombreAcceso.value,
        apellidoPaterno: this.datosForm.controls.apellidoPaternoAcceso.value,
        apellidoMaterno: this.datosForm.controls.apellidoMaternoAcceso.value,
      });
      this.datosForm.controls.nombre.markAsTouched();
      this.datosForm.controls.apellidoPaterno.markAsTouched();
      this.datosForm.controls.apellidoMaterno.markAsTouched();
    } else {
      this.datosForm.patchValue({
        nombre: '',
        apellidoPaterno: '',
        apellidoMaterno: '',
      });
      this.datosForm.controls.nombre.markAsUntouched();
      this.datosForm.controls.apellidoPaterno.markAsUntouched();
      this.datosForm.controls.apellidoMaterno.markAsUntouched();
    }
    this.guardarBorradorSilencioso();
  }

  alternarMismaInfoAccesoRepresentante(usarInfoAcceso: boolean): void {
    this.datosForm.controls.mismaInfoAccesoRepresentante.setValue(usarInfoAcceso, { emitEvent: false });
    if (usarInfoAcceso) {
      this.datosForm.patchValue(this.obtenerDatosParaRepresentanteDesdeCheck() as any);
      [
        'nombreRepresentante',
        'apellidoPaternoRepresentante',
        'apellidoMaternoRepresentante',
        'calleRepresentante',
        'numeroExteriorRepresentante',
        'numeroInteriorRepresentante',
        'codigoPostalRepresentante',
        'coloniaRepresentante',
        'municipioRepresentante',
        'estadoRepresentante',
        'locationIDRepresentante',
        'correoRepresentante',
        'telefonoRepresentante',
        'telefonoAdicionalRepresentante',
      ].forEach(campo => this.datosForm.get(campo)?.markAsTouched());
    } else {
      this.datosForm.patchValue({
        nombreRepresentante: '',
        apellidoPaternoRepresentante: '',
        apellidoMaternoRepresentante: '',
        calleRepresentante: '',
        numeroExteriorRepresentante: '',
        numeroInteriorRepresentante: '',
        codigoPostalRepresentante: '',
        coloniaRepresentante: '',
        municipioRepresentante: '',
        estadoRepresentante: '',
        locationIDRepresentante: '',
        correoRepresentante: '',
        telefonoRepresentante: '',
        telefonoAdicionalRepresentante: '',
      });
      [
        'nombreRepresentante',
        'apellidoPaternoRepresentante',
        'apellidoMaternoRepresentante',
        'calleRepresentante',
        'numeroExteriorRepresentante',
        'numeroInteriorRepresentante',
        'codigoPostalRepresentante',
        'coloniaRepresentante',
        'municipioRepresentante',
        'estadoRepresentante',
        'locationIDRepresentante',
        'correoRepresentante',
        'telefonoRepresentante',
        'telefonoAdicionalRepresentante',
      ].forEach(campo => this.datosForm.get(campo)?.markAsUntouched());
    }
    this.guardarBorradorSilencioso();
  }

  private obtenerDatosParaRepresentanteDesdeCheck(): Record<string, string> {
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    const entidad = this.esSucursalPaqueteSucursalesMultiples && nodo ? this.buscarEntidadPadre(nodo.id) : undefined;
    const datosEntidad = entidad ? this.obtenerDatosPorSucursal()[entidad.id] : undefined;
    const entidadEsPersonaMoral = this.tipoPersonaPayload(datosEntidad?.['tipoPersona']) === 'PM';
    const sucursalEsPersonaMoral = this.tipoPersonaPayload(this.datosForm.controls.tipoPersona.value) === 'PM';

    if (datosEntidad && entidadEsPersonaMoral && sucursalEsPersonaMoral) {
      return Object.fromEntries([
        ...this.camposNombreRepresentante,
        ...this.camposDireccionRepresentante,
        'correoRepresentante',
        'telefonoRepresentante',
        'telefonoAdicionalRepresentante',
      ].map(campo => [campo, this.valorTexto(datosEntidad[campo])]));
    }

    return {
      nombreRepresentante: this.valorTexto(datosEntidad?.['nombreAcceso']) || this.datosForm.controls.nombreAcceso.value,
      apellidoPaternoRepresentante: this.valorTexto(datosEntidad?.['apellidoPaternoAcceso']) || this.datosForm.controls.apellidoPaternoAcceso.value,
      apellidoMaternoRepresentante: this.valorTexto(datosEntidad?.['apellidoMaternoAcceso']) || this.datosForm.controls.apellidoMaternoAcceso.value,
      correoRepresentante: this.valorTexto(datosEntidad?.['correo']) || this.datosForm.controls.correo.value,
      telefonoRepresentante: this.valorTexto(datosEntidad?.['telefono']) || this.datosForm.controls.telefono.value,
    };
  }

  volverDesdeComercio(): void {
    if (this.mostrarArbolWizard && this.retrocederANodoAnteriorArbol()) {
      this.guardarBorradorSilencioso();
      return;
    }

    this.irAlPaso(this.requierePantallaArbolNegocio() ? 7 : 6);
  }

  volverDesdeAccesos(): void {
    if (this.pasoGeneralesDebeSaltarse) {
      this.irAlPaso(1); // salta el paso 2 hacia atrás también
    } else {
      this.irAlPaso(2);
    }
  }

  continuarAccesos(): void {
    this.accesosForm.markAllAsTouched();
    if (this.accesosForm.invalid) return;
    this.guardarAccesosNodoActual();
    this.marcarPasoCompletado(3);
    this.guardarBorradorSilencioso();
    if (this.mostrarCuentaLiquidacion) {
      this.irAlPaso(4);
    } else if (this.mostrarPasoDocumentos) {
      this.marcarPasoCompletado(4);
      this.irAlPaso(5);
    } else {
      this.marcarPasoCompletado(4);
      this.finalizarRegistro();
    }
  }

  private continuarDesdePasoSinAccesos(): void {
    this.marcarPasoCompletado(3);
    this.guardarBorradorSilencioso();
    if (this.mostrarCuentaLiquidacion) {
      this.irAlPaso(4);
    } else if (this.mostrarPasoDocumentos) {
      this.marcarPasoCompletado(4);
      this.irAlPaso(5);
    } else {
      this.marcarPasoCompletado(4);
      this.finalizarRegistro();
    }
  }

  continuarLiquidacion(): void {
    if (this.liquidacionForm.invalid) { this.liquidacionForm.markAllAsTouched(); return; }
    this.marcarPasoCompletado(4);
    this.guardarBorradorSilencioso();
    if (this.mostrarPasoDocumentos) {
      this.irAlPaso(5);
    } else {
      this.finalizarRegistro();
    }
  }

  finalizarRegistro(): void {
    if (this.enviandoPreRegistro) return;
    if (!this.prospectoCreado) { this.irAlPaso(2); return; }
    this.guardarCapturaNodoActual();
    this.guardarDocumentosNodoActual();
    this.guardarBorradorSilencioso();
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.arbolNegocioWizard[0].id;
    if (!this.guidsRegistrados[nodoId]) { this.mostrarErrorPreRegistro('Falta el GUID confirmado del nodo. No se enviará otra alta.'); return; }
    const documents: DocumentoRegistroCompleto[] = [];
    for (const doc of this.documentosVisibles) {
      if (doc.archivo) documents.push({ nodoId, numeroDocumento: String(doc.numero), file: doc.archivo });
    }
    const nodosCapturables = this.nodosCapturablesParaFlujo();
    const esUltimoNodo = nodosCapturables[nodosCapturables.length - 1]?.id === nodoId;
    const continuar = () => {
      this.marcarNodoActualCompletado();
      if (this.avanzarASiguienteSucursal()) {
        this.guardarBorradorSilencioso();
        return;
      }
      this.finalizacionPendiente = this.puedeFinalizarPreregistro();
      this.guardarBorradorSilencioso();
    };
    if (!this.guardadoNodoConfirmado(nodoId)) {
      this.informarPendienteNodo(this.buscarNodoArbol(nodoId)!);
      return;
    }
    if (!documents.length) {
      this.marcarNodoActualCompletado();
      if (!this.nodoArbolCompletado(nodoId)) { this.informarPendienteNodo(this.buscarNodoArbol(nodoId)!); return; }
      if (!this.hayNodoSiguienteArbol()) this.confirmarAvance('Se registró correctamente', this.buscarNodoArbol(nodoId)?.nombre || '');
      continuar();
      return;
    }
   
    this.enviandoPreRegistro = true;
    this.avanceService.subirDocumentos(this.comprobanteAvance, documents).subscribe({
      next: response => {
        this.enviandoPreRegistro = false;
        if (response.success !== true) { this.mostrarErrorPreRegistro('El proveedor no confirmó los documentos. Los archivos seleccionados se conservan.'); return; }
       
       
      const transicion = response.documentacion;
const estatusConfirmado =
  (transicion?.estado === 'actualizado' && transicion.idStatus === 30)
  || transicion?.estado === 'ya-en-30';

if (estatusConfirmado) {
  this.transicionDocumentalConfirmada = true;
}



        this.confirmarGuardadoNodo(nodoId, true);
        this.confirmarAvance('Se subió la documentación correctamente', this.buscarNodoArbol(nodoId)?.nombre || '');
        continuar();
      },
      error: error => {
  this.enviandoPreRegistro = false;

  if (error instanceof HttpErrorResponse && error.status === 0) {
    this.mostrarErrorPreRegistro(
      'Tu registro ya fue creado, pero no fue posible confirmar ' +
      'la carga de documentos. Verifica tu conexión a Internet. ' +
      'No cierres ni recargues esta página.'
    );

    this.tituloResultadoPreRegistro =
      'Carga de documentos no confirmada';

    this.reintentoDocumentalDisponible = true;
    return;
  }

  this.mostrarErrorPreRegistro(
    this.obtenerMensajeErrorPreRegistro(error)
  );
},
    });
  }

  private imprimirPayloadPreRegistro(): PayloadPreRegistro {
    this.guardarDatosSucursalActual();
    this.guardarAccesosNodoActual();
    this.guardarDocumentosNodoActual();
    const payload = this.construirPayloadPreRegistro();
    const payloadJson = JSON.stringify(payload, null, 2);
    try {
      localStorage.setItem(this.payloadKey, payloadJson);
    } catch { /* no-op */ }
    return payload;
  }

  private enviarPreRegistroCompleto(payload: PayloadPreRegistro): void {
    if (!this.comprobanteAfiliacionVigente()) {
      this.solicitarNuevaValidacionAfiliacion();
      return;
    }
    let solicitud: SolicitudRegistroCompleto;
    try {
      solicitud = {
        comprobante: this.comprobanteAfiliacion,
        tipoNegocio: this.tipoNegocioBff(),
        payload,
        arbol: this.arbolNegocioWizard,
        documentos: this.prepararDocumentosParaBff(),
      };
      // Validar antes de marcar el intento; un error local no envió el registro.
      this.preregistroCompletoService.construirFormData(solicitud);
    } catch (error) {
      this.enviandoPreRegistro = false;
      this.mostrarErrorPreRegistro(error instanceof Error ? error.message : 'Revisa los datos del registro.');
      return;
    }
    const tiposCompletos = (value: unknown): boolean => {
      if (!value || typeof value !== 'object') return true;
      return Object.entries(value).every(([key, child]) => key === 'typeOfBusiness'
        ? typeof child === 'number' && child > 0 : tiposCompletos(child));
    };
    if (!tiposCompletos(payload)) {
      this.enviandoPreRegistro = false;
      this.mostrarErrorPreRegistro('Espera a que se carguen los tipos de comercio, incluidas las cajas, antes de enviar.');
      return;
    }
    this.nombreComercioRegistrado = this.nombreComercioDelNodoPadre(payload);
this.guardarBorradorSilencioso();
    this.preregistroCompletoService.enviarPreRegistro(solicitud).subscribe({
      next: response => {
        if (response?.success === true) {
          this.completarRegistroExitoso();
          return;
        }
        this.enviandoPreRegistro = false;
        this.registroTerminado = false;
        this.mostrarErrorPreRegistro(response?.success === false
          ? 'El BFF informó un error. El registro puede haberse procesado parcialmente. Verifica su estado con soporte antes de volver a registrar.'
          : 'El BFF no confirmó el resultado del registro. Verifica su estado con soporte antes de volver a registrar.');
      },
      error: error => {
        this.enviandoPreRegistro = false;
        this.registroTerminado = false;
        this.mostrarErrorPreRegistro(error instanceof HttpErrorResponse && error.status === 404
          ? 'La ruta de registro del BFF no está disponible en este dominio (HTTP 404). Falta habilitar /preregistro/registro-completo en la infraestructura pública. Verifica el estado antes de volver a registrar.'
          : 'No se pudo confirmar el resultado del registro. La solicitud puede haberse procesado. No la repitas; verifica su estado con soporte.');
      }
    });
  }

  private tipoNegocioBff(): TipoNegocioBff {
    const tipo = this.tipoNegocioSeleccionado?.id;
    if (tipo === 'comercio-unico' || tipo === 'individual') return 'individual';
    if (tipo === 'empresa-holding' || tipo === 'sucursales-multiples' || tipo === 'auditor-unico') return tipo;
    throw new Error('Selecciona un tipo de negocio antes de enviar.');
  }

  private prepararDocumentosParaBff(): DocumentoRegistroCompleto[] {
    const documentos: DocumentoRegistroCompleto[] = [];
    const comercioPorNodo = this.obtenerComercioPorNodo();
    const datosPorNodo = this.obtenerDatosPorSucursal();
    // Recorrer el árbol vigente excluye documentos de nodos eliminados.
    for (const nodo of this.nodosCapturablesParaFlujo()) {
      const idCaptura = this.mostrarArbolWizard ? nodo.id : 'preregistro';
      const fuente = this.nodoFuenteDocumentosId(idCaptura);
      const archivos = this.documentosPorNodo[fuente] ?? {};
      const comercio = comercioPorNodo[nodo.id] ?? this.comercioForm.getRawValue();
      const datos = datosPorNodo[nodo.id] ?? this.datosForm.getRawValue();
      const tipo = ['Referenciador', 'Comisionista'].includes(comercio.nivel) ? comercio.nivel : comercio.tipoComercio;
      for (const regla of this.obtenerReglasDocumentos(tipo, String(datos['tipoPersona'] ?? ''), nodo.id)) {
        const documento = archivos[regla.numero];
        if (!documento?.archivo) {
          if (regla.obligatorio || documento?.archivoNombre) {
            throw new Error(`Vuelve a adjuntar el documento ${regla.numero} de ${nodo.nombre}. El borrador conserva nombres, no archivos.`);
          }
          continue;
        }
        documentos.push({ nodoId: nodo.id, numeroDocumento: String(regla.numero), file: documento.archivo });
      }
      if (!this.mostrarArbolWizard) break;
    }
    return documentos;
  }

  private puedeFinalizarPreregistro(): boolean {
  return this.prospectoCreado
    && !this.enviandoPreRegistro
    && this.resultadoPreRegistroExitoso
    && this.nodosCapturablesParaFlujo().length > 0
    && !this.primerNodoPendienteArbol();
}

  private completarRegistroExitoso(): void {
    this.enviandoPreRegistro = false;
    this.marcarPasoCompletado(5);
    this.registroTerminado = true;
    this.errorEnvioPreRegistro = '';
    this.guardarBorradorSilencioso();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private nombreComercioDelNodoPadre(payload: unknown): string {
    const nodos: ObjetoRespuestaPreregistro[] = [];
    const raiz = this.extraerObjetoRespuesta(payload);
    nodos.push(raiz);

    const entidad = this.extraerEntitysRespuesta(raiz)[0];
    if (entidad) {
      nodos.push(entidad);
      const sucursal = this.extraerBranchOficcesRespuesta(entidad)[0];
      if (sucursal) nodos.push(sucursal);
    }

    for (const nodo of nodos) {
      const nombre = this.valorTexto(nodo['nameCommerce']) || this.valorTexto(nodo['businessName']);
      if (nombre) return nombre;
    }
    return '';
  }

  reintentoDocumentalDisponible = false;

  reintentarCargaDocumental(): void {
  if (this.enviandoPreRegistro || !this.reintentoDocumentalDisponible) {
    return;
  }

  if (!this.prospectoCreado || !this.comprobanteAvance) {
    this.mostrarErrorPreRegistro(
      'No fue posible recuperar el registro existente. ' +
      'No vuelvas a registrar el comercio.'
    );
    return;
  }

  const comprobante = this.comprobanteAvance;

  const nodoId =
    this.arbolNegocioForm.controls.nodoSeleccionado.value ||
    this.arbolNegocioWizard[0]?.id;

  const guid = this.guidsRegistrados[nodoId];

  this.enviandoPreRegistro = true;

  this.avanceService.consultar(comprobante).subscribe({
    next: response => {
      this.enviandoPreRegistro = false;

      if (
        response.success !== true ||
        response.comercioCreado !== true ||
        this.comprobanteAvance !== comprobante ||
        !guid ||
        response.guidsPorNodo?.[nodoId] !== guid ||
        (this.arbolNegocioForm.controls.nodoSeleccionado.value ||
          this.arbolNegocioWizard[0]?.id) !== nodoId
      ) {
        this.mostrarErrorPreRegistro(
          'No fue posible confirmar el comercio registrado. ' +
          'Los archivos seleccionados se conservan. ' +
          'No se realizará otra alta.'
        );
        return;
      }

      this.cerrarModalResultadoPreRegistro();
      this.finalizarRegistro();
    },

    error: error => {
      this.enviandoPreRegistro = false;

      this.mostrarErrorPreRegistro(
        'No fue posible consultar el registro existente. ' +
        'Los archivos seleccionados se conservan. ' +
        'No se realizará otra alta.'
      );

      if (error instanceof HttpErrorResponse && error.status === 0) {
        this.reintentoDocumentalDisponible = true;
        this.tituloResultadoPreRegistro =
          'Carga de documentos no confirmada';
      }
    }
  });
}

cerrarModalResultadoPreRegistro(): void {
  if (this.errorPesoArchivo) { this.errorPesoArchivo = null; return; }
  if (this.enviandoPreRegistro) return;

  this.reintentoDocumentalDisponible = false;

    this.mostrarModalResultadoPreRegistro = false;
    this.tituloResultadoPreRegistro = '';
    this.mensajeResultadoPreRegistro = '';
    if (this.finalizacionPendiente && this.puedeFinalizarPreregistro()) {
      this.nombreComercioRegistrado = this.arbolNegocioWizard[0]?.nombre || '';
      this.completarRegistroExitoso();
    }
    this.finalizacionPendiente = false;
  }

  private mostrarErrorPreRegistro(mensaje: string): void {
    this.reintentoDocumentalDisponible = false;
    this.resultadoPreRegistroExitoso = false;
    this.finalizacionPendiente = false;
    this.errorEnvioPreRegistro = mensaje;
    this.tituloResultadoPreRegistro = 'No se pudo completar el registro';
    this.mensajeResultadoPreRegistro = mensaje;
    this.mostrarModalResultadoPreRegistro = true;
  }

  private obtenerMensajeErrorPreRegistro(error?: unknown): string {
    const mensaje = this.extraerMensajeErrorHttp(error);
    if (mensaje.toLowerCase().includes('email ya existe')) {
      const campo = this.marcarCampoEmailDuplicado();
      return campo
        ? `${mensaje}. Revisa el campo ${campo}.`
        : mensaje;
    }

    return mensaje || 'No se pudo completar el registro. Intenta nuevamente en unos minutos.';
  }

  private extraerMensajeErrorHttp(error: unknown): string {
    if (error instanceof Error && !(error instanceof HttpErrorResponse)) return error.message;
    if (error instanceof HttpErrorResponse) {
      return this.extraerMensajeErrorBody(error.error) || error.message || '';
    }

    return this.extraerMensajeErrorBody(error);
  }

  private extraerMensajeErrorBody(error: unknown): string {
    if (typeof error === 'string') return error.trim();
    if (!this.esObjetoRespuesta(error)) return '';

    const posibles = [
      error['message'],
      error['mensaje'],
      error['error'],
      error['detail'],
      error['description'],
    ];
    const directo = posibles.find(valor => typeof valor === 'string' && valor.trim());
    if (typeof directo === 'string') return directo.trim();

    for (const value of Object.values(error)) {
      const nested = this.extraerMensajeErrorBody(value);
      if (nested) return nested;
    }

    return '';
  }

  private marcarCampoEmailDuplicado(): string {
    const campos: Array<{ campo: string; etiqueta: string }> = [
      { campo: 'correoComercial', etiqueta: 'Correo Electrónico de Contacto Comercial' },
      { campo: 'correoRepresentante', etiqueta: 'Correo Electrónico del Representante Legal' },
      { campo: 'correo', etiqueta: 'Correo electrónico' },
    ];

    const primerCampoConValor = campos.find(({ campo }) => this.valorTexto(this.datosForm.get(campo)?.value));
    if (!primerCampoConValor) return '';

    const control = this.datosForm.get(primerCampoConValor.campo);
    control?.setErrors({ ...(control.errors ?? {}), emailDuplicado: true });
    control?.markAsTouched();
    this.pasoActual = 2;

    return primerCampoConValor.etiqueta;
  }

  private extraerEntitysRespuesta(response: unknown): ObjetoRespuestaPreregistro[] {
    const preRegistrationRequest = this.extraerPreRegistrationResponse(response);
    const entitys = preRegistrationRequest['entitys'];
    return Array.isArray(entitys) ? entitys.filter(this.esObjetoRespuesta) : [];
  }

  private extraerPreRegistrationResponse(response: unknown): ObjetoRespuestaPreregistro {
    const root = this.extraerObjetoRespuesta(response);
    return this.esObjetoRespuesta(root['preRegistrationRequest'])
      ? root['preRegistrationRequest']
      : this.esObjetoRespuesta(root['preRegistrationResponse'])
        ? root['preRegistrationResponse']
        : this.esObjetoRespuesta(root['rows'])
          ? root['rows']
          : root;
  }

  private extraerBranchOficcesRespuesta(entity: unknown): ObjetoRespuestaPreregistro[] {
    const objeto = this.extraerObjetoRespuesta(entity);
    const branchOficces = objeto['branchOficces'] ?? objeto['branchOffices'];
    return Array.isArray(branchOficces) ? branchOficces.filter(this.esObjetoRespuesta) : [];
  }

  private extraerObjetoRespuesta(response: unknown): ObjetoRespuestaPreregistro {
    return this.esObjetoRespuesta(response) ? response : {};
  }

  private esObjetoRespuesta(response: unknown): response is ObjetoRespuestaPreregistro {
    return typeof response === 'object' && response !== null && !Array.isArray(response);
  }

  private construirPayloadPreRegistro(): PayloadPreRegistro {
    if (this.tipoNegocioSeleccionado?.id === 'empresa-holding') {
      return this.construirPayloadPaqueteSubAfiliado();
    }

    if (['sucursales-multiples', 'auditor-unico'].includes(this.tipoNegocioSeleccionado?.id || '')) {
      return this.construirPayloadPaqueteSucursalesMultiples();
    }

    const nodoId = this.nodoBranchOfficeActualId();
    return {
      entitys: [
        {
          branchOficces: [
            {
              ...this.construirComercioPayload(nodoId, { omitirDatosContactoPrincipal: true }),
              ...this.referenciaAfiliacionPayload(),
            },
          ],
        },
      ],
    };
  }

  private construirPayloadPaqueteSucursalesMultiples(): { entitys: any[] } {
    const entidad = this.aplanarArbolNegocio(this.arbolNegocioWizard).find(nodo => nodo.nivel === 'entidad');
    const entidadId = entidad?.id || 'entidad-1';
    const sucursales = (entidad?.hijos ?? this.aplanarArbolNegocio(this.arbolNegocioWizard))
      .filter(nodo => nodo.nivel === 'sucursal');

    const { poss: _possEntidad, ...payloadEntidad } = this.construirComercioPayload(entidadId, { usarFormularioActual: false });

    return {
      entitys: [
        {
          ...payloadEntidad,
          ...this.referenciaAfiliacionPayload(),
          branchOficces: sucursales.map(sucursal => this.construirComercioPayload(sucursal.id, {
            omitirDatosContactoPrincipal: true,
            omitirEmailTelefonoPrincipal: true,
            usarFormularioActual: false,
          })),
        },
      ],
    };
  }

  private construirPayloadPaqueteSubAfiliado(): PayloadPreRegistro {
    const subAfiliado = this.arbolNegocioWizard.find(nodo => nodo.nivel === 'sub-afiliado');
    const subAfiliadoId = subAfiliado?.id || 'sub-afiliado-1';
    const { poss: _possSubAfiliado, ...payloadSubAfiliado } = this.construirComercioPayload(subAfiliadoId, { usarFormularioActual: false });
    const entidades = (subAfiliado?.hijos ?? [])
      .filter(nodo => nodo.nivel === 'entidad')
      .map(entidad => this.construirEntidadConSucursalesPayload(entidad));

    return {
      ...payloadSubAfiliado,
      ...this.referenciaAfiliacionPayload(),
      entitys: entidades,
    };
  }

  private referenciaAfiliacionPayload(): { referrerNodeId?: number } {
    return !this.contextoAlta && this.referrerNodeId !== null ? { referrerNodeId: this.referrerNodeId } : {};
  }

  private construirEntidadConSucursalesPayload(entidad: NodoArbolNegocio): any {
    const { poss: _possEntidad, ...payloadEntidad } = this.construirComercioPayload(entidad.id, {
      omitirDatosContactoPrincipal: true,
      omitirEmailTelefonoPrincipal: true,
      usarFormularioActual: false,
    });
    return {
      ...payloadEntidad,
      branchOficces: (entidad.hijos ?? [])
        .filter(nodo => nodo.nivel === 'sucursal')
        .map(sucursal => this.construirSucursalConCajasPayload(sucursal)),
    };
  }

  private construirSucursalConCajasPayload(sucursal: NodoArbolNegocio): any {
    const { poss: _possSucursal, ...payloadSucursal } = this.construirComercioPayload(sucursal.id, {
      omitirDatosContactoPrincipal: true,
      omitirEmailTelefonoPrincipal: true,
      usarFormularioActual: false,
    });
    return {
      ...payloadSucursal,
      poss: this.construirPossPayloadPorSucursal(sucursal),
    };
  }

  private construirComercioPayload(nodoId: string, opciones: { omitirDatosContactoPrincipal?: boolean; omitirEmailTelefonoPrincipal?: boolean; usarFormularioActual?: boolean } = {}): any {
    const datosPorSucursal = this.obtenerDatosPorSucursal();
    const accesosPorSucursal = this.obtenerAccesosPorSucursal();
    const usarFormularioActual = opciones.usarFormularioActual !== false;
    let datos = usarFormularioActual
      ? this.combinarPreferirLlenos(datosPorSucursal[nodoId] ?? {}, this.datosForm.getRawValue())
      : datosPorSucursal[nodoId] ?? {};
    const accesos = usarFormularioActual
      ? this.combinarPreferirLlenos(accesosPorSucursal[nodoId] ?? {}, this.accesosForm.getRawValue())
      : accesosPorSucursal[nodoId] ?? {};
    const comercioGuardado = this.obtenerComercioPorNodo()[nodoId];
    const comercio = comercioGuardado ?? this.comercioForm.getRawValue();
    const tipoComercioPayload = this.tipoComercioPayload(nodoId, comercio.tipoComercio);
    const typeOfBusiness = this.typeOfBusinessPayload(nodoId, tipoComercioPayload, comercio.tipoComercioId);
    if (!typeOfBusiness) throw new Error('Tipo de comercio pendiente de catálogo');
    datos = this.sincronizarRepresentanteDesdePersonaFisica(datos, tipoComercioPayload);
    const tipoPersona = this.tipoPersonaPayload(datos['tipoPersona']);
    const emailComercio = this.valorTexto(datos['correo'])
      || this.valorTexto(datos['correoComercial'])
      || this.valorTexto(accesos['adminCorreo']);
    const telefonoComercio = this.valorTexto(datos['telefono'])
      || this.valorTexto(datos['telefonoComercial'])
      || this.valorTexto(accesos['adminTelefono']);
    const incluirContactoPrincipal = !opciones.omitirDatosContactoPrincipal;
    // Los hijos todavía no capturados conservan su payload inicial vacío.
    const validarGiro = !this.contextoAlta || nodoId === this.contextoAlta.arbol[0]?.id;
    if (validarGiro && tipoPersona === 'PM' && this.buscarNodoArbol(nodoId)?.nivel !== 'caja'
      && (!this.codigoGiroValido(datos['giroId']) || !this.codigoGiroValido(datos['mcc'])
        || !this.valorTexto(datos['descripcionGiro']))) {
      throw new Error('Giro pendiente de selección en catálogo');
    }

    return {
      nameCommerce: this.valorTexto(datos['nombreComercial']) || this.valorTexto(datos['razonSocial'])
        || (this.contextoAlta ? this.buscarNodoArbol(nodoId)?.nombre || '' : ''),
      businessName: this.valorTexto(datos['razonSocial']) || this.valorTexto(datos['nombreComercial']),
      idBussinesLine: this.valorNumero(datos['mcc']),
      idActivity: this.valorNumero(datos['actividadId']),
      email: opciones.omitirEmailTelefonoPrincipal ? '' : emailComercio,
      password: this.valorTexto(accesos['pinContrasena']),
      
      
     name: tipoPersona === 'PF'
  ? this.valorTexto(datos['nombre'])
  : incluirContactoPrincipal
    ? this.valorTexto(datos['nombreContactoComercial']) || this.valorTexto(accesos['adminNombre'])
    : '',

paternalSurname: tipoPersona === 'PF'
  ? this.valorTexto(datos['apellidoPaterno'])
  : incluirContactoPrincipal
    ? this.valorTexto(datos['apellidoPaternoContactoComercial']) || this.valorTexto(accesos['adminPaterno'])
    : '',

maternalSurname: tipoPersona === 'PF'
  ? this.valorTexto(datos['apellidoMaterno'])
  : incluirContactoPrincipal
    ? this.valorTexto(datos['apellidoMaternoContactoComercial']) || this.valorTexto(accesos['adminMaterno'])
    : '',

      phoneNumber: opciones.omitirEmailTelefonoPrincipal ? '' : telefonoComercio,
      rfc: this.valorTexto(datos['rfc']),
      curp: this.valorTexto(datos['curp']),
      fiscalRegime: this.codigoRegimenFiscal(datos['regimenFiscal']),
      typePerson: tipoPersona,
      businessActivityCode: this.valorTexto(datos['mcc']),
      bussinesLineDescription: this.valorTexto(datos['descripcionGiro']),
      typeOfBusiness,
      commerceAddress: [
        this.construirDireccionPayload('DF', datos, ''),
        this.construirDireccionPayload('DC', datos, 'Comercial'),
      ].map(address => this.prospectoCreado ? address : { ...address, commerceAddressID: null, commerceID: null }),
      contacts: this.construirContactosPayload(datos, tipoPersona, tipoComercioPayload, incluirContactoPrincipal),
      poss: this.construirPossPayload(accesos, nodoId),
    };
  }

  private construirContactosPayload(datos: Record<string, string | boolean>, tipoPersona: string, tipoComercio: string, incluirContactoPrincipal: boolean): any[] {
    const requiereRepresentante = this.requiereDatosRepresentante(tipoComercio, tipoPersona);

    if (tipoPersona === 'PF') {
      return this.contactoComercialComoLista(datos);
    }

    if (!requiereRepresentante) {
      return this.contactoComercialComoLista(datos);
    }

    const contactoRepresentante = this.construirContactoRepresentantePayload(datos);
    return [
      ...(contactoRepresentante ? [contactoRepresentante] : []),
      ...this.contactoComercialComoLista(datos),
    ];
  }

  private contactoComercialComoLista(datos: Record<string, string | boolean>): any[] {
    const contacto = this.construirContactoComercialPayload(datos);
    return contacto ? [contacto] : [];
  }

  private construirContactoRepresentantePayload(datos: Record<string, string | boolean>): any | null {
    const address = this.construirDireccionRepresentantePayload(datos);
    const tieneDatosRepresentante = [
      datos['nombreRepresentante'],
      datos['apellidoPaternoRepresentante'],
      datos['apellidoMaternoRepresentante'],
      datos['telefonoRepresentante'],
      datos['telefonoAdicionalRepresentante'],
      datos['correoRepresentante'],
      address['street'],
      address['exteriorNumber'],
      address['interiorNumber'],
      address['postalCode'],
      address['district'],
      address['municipality'],
      address['state'],
      address['idLocation'],
    ].some(valor => this.valorTexto(valor).length > 0);

    if (!tieneDatosRepresentante) return null;

    return {
      type: 1,
      name: this.valorTexto(datos['nombreRepresentante']),
      paternalSurname: this.valorTexto(datos['apellidoPaternoRepresentante']),
      maternalSurname: this.valorTexto(datos['apellidoMaternoRepresentante']),
      phoneNumber: this.valorTexto(datos['telefonoRepresentante']),
      additionaPhoneNumber: this.valorTexto(datos['telefonoAdicionalRepresentante']),
      email: this.valorTexto(datos['correoRepresentante']),
      address,
    };
  }

  private construirContactoComercialPayload(datos: Record<string, string | boolean>): any | null {
    const address = this.construirDireccionPayload('DC', datos, 'Comercial');
    const tieneDatosComerciales = [
      datos['nombreContactoComercial'],
      datos['apellidoPaternoContactoComercial'],
      datos['apellidoMaternoContactoComercial'],
      datos['telefonoComercial'],
      datos['telefonoAdicionalComercial'],
      datos['correoComercial'],
      address['postalCode'],
      address['roadType'],
      address['roadName'],
      address['extNum'],
      address['intNum'],
      address['district'],
      address['location'],
      address['municipality'],
      address['federativeEntity'],
      address['betweenStreet'],
      address['andStreet'],
      address['locationID'],
    ].some(valor => this.valorTexto(valor).length > 0);

    if (!tieneDatosComerciales) return null;

    return {
      type: 2,
      name: this.valorTexto(datos['nombreContactoComercial']),
      paternalSurname: this.valorTexto(datos['apellidoPaternoContactoComercial']),
      maternalSurname: this.valorTexto(datos['apellidoMaternoContactoComercial']),
      phoneNumber: this.valorTexto(datos['telefonoComercial']),
      additionaPhoneNumber: this.valorTexto(datos['telefonoAdicionalComercial']),
      email: this.valorTexto(datos['correoComercial']),
      address: null,
    };
  }

  private construirDireccionRepresentantePayload(datos: Record<string, string | boolean>): Record<string, string> {
    return {
      street: this.valorTexto(datos['calleRepresentante']),
      exteriorNumber: this.valorTexto(datos['numeroExteriorRepresentante']),
      interiorNumber: this.valorTexto(datos['numeroInteriorRepresentante']),
      postalCode: this.valorTexto(datos['codigoPostalRepresentante']),
      district: this.valorTexto(datos['coloniaRepresentante']),
      municipality: this.valorTexto(datos['municipioRepresentante']),
      state: this.valorTexto(datos['estadoRepresentante']),
      idLocation: this.valorTexto(datos['locationIDRepresentante']) || this.valorTexto(datos['coloniaRepresentante']),
    };
  }

  private nodoBranchOfficeActualId(): string {
    const nodoSeleccionado = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    if (nodoSeleccionado?.nivel === 'sucursal') return nodoSeleccionado.id;
    if (nodoSeleccionado?.nivel === 'caja') {
      return nodoSeleccionado.id.replace(/-caja-\d+$/, '');
    }
    const sucursal = this.aplanarArbolNegocio(this.arbolNegocioWizard).find(nodo => nodo.nivel === 'sucursal');
    return sucursal?.id || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
  }

  private tipoComercioPayload(nodoId: string, tipoActual: string): string {
    return this.valorTexto(tipoActual)
      || this.valorTexto(this.obtenerComercioPorNodo()[nodoId]?.tipoComercio)
      || this.valorTexto(this.tipoNegocioSeleccionado?.tipoComercio)
      || 'Sucursales Únicas';
  }

  private typeOfBusinessPayload(nodoId: string, tipoComercio: string, tipoComercioId?: number): number {
    // Solo valores recibidos del catálogo: referencias opacas con el BFF nuevo.
    if (this.contextoAlta && nodoId) return this.contextoAlta.comercios[nodoId]?.tipoComercioId || 0;
    return this.typeOfBusinessPorTipoComercio[tipoComercio] || tipoComercioId || 0;
  }

  private construirDireccionPayload(addressType: 'DF' | 'DC', datos: Record<string, string | boolean>, sufijo: '' | 'Comercial'): Record<string, string> {
    const campo = (nombre: string) => this.valorTexto(datos[`${nombre}${sufijo}`]);
    return {
      addressType,
      postalCode: campo('codigoPostal'),
      roadType: campo('tipoVialidad'),
      roadName: campo('nombreVialidad'),
      extNum: campo('numeroExterior'),
      intNum: campo('numeroInterior'),
      district: campo('colonia'),
      location: campo('localidad'),
      municipality: campo('municipio'),
      federativeEntity: campo('entidadFederativa'),
      betweenStreet: campo('entreCalle'),
      andStreet: campo('yCalle'),
      locationID: campo('locationID'),
    };
  }

  private construirPossPayload(accesos: Record<string, string | boolean>, nodoId?: string): any[] {
    const sucursal = nodoId ? this.buscarNodoArbol(nodoId) : undefined;
    if (sucursal?.nivel === 'sucursal') {
      return this.construirPossPayloadPorSucursal(sucursal, accesos);
    }

    const totalCajas = Math.max(1, this.valorNumero(accesos['cajasTPV'], 1));
    return this.construirPossPorTotal(totalCajas, accesos);
  }

  private construirPossPayloadPorSucursal(sucursal: NodoArbolNegocio, accesos?: Record<string, string | boolean>): any[] {
    const accesosNodo = accesos ?? this.obtenerAccesosPorSucursal()[sucursal.id] ?? this.accesosForm.getRawValue();
    const cajas = (sucursal.hijos ?? []).filter(nodo => nodo.nivel === 'caja');
    if (cajas.length) {
      return cajas.map((caja, index) => this.construirPosPayload(caja, index, accesosNodo));
    }

    return this.construirPossPorTotal(1, accesosNodo);
  }

  private construirPossPorTotal(totalCajas: number, accesos: Record<string, string | boolean>): any[] {
    return Array.from({ length: totalCajas }, (_, index) => this.construirPosPayload(undefined, index, accesos));
  }

  private construirPosPayload(caja: NodoArbolNegocio | undefined, index: number, accesos: Record<string, string | boolean>): any {
    const nombreCaja = caja?.nombre || `CAJA ${this.formatearNumero(index + 1)}`;
    const tipoComercioCaja = caja
      ? this.tipoComercioPayload(caja.id, this.obtenerComercioPorNodo()[caja.id]?.tipoComercio || this.tipoComercioAutomaticoPorNodo(caja))
      : 'Cuenta Terminal Pin Rapido';

    const datosCaja = caja ? this.obtenerDatosPorSucursal()[caja.id] ?? {} : {};
    return {
      ...(!this.prospectoCreado ? { commerceAddress: [
        this.construirDireccionPayload('DF', datosCaja, ''),
        this.construirDireccionPayload('DC', datosCaja, 'Comercial'),
      ].map(address => ({ ...address, commerceAddressID: null, commerceID: null })) } : {}),
      nameCommerce: nombreCaja,
      name: nombreCaja,
      paternalSurname: 'ND',
      maternalSurname: 'ND',
      password: this.valorTexto(accesos['pinContrasena']),
      liquidationLevel: '0',
      dispersionAccount: 'CONC_ADQUI',
      isAliasUser: true,
      typeOfBusiness: caja
        ? this.typeOfBusinessPayload(caja.id, tipoComercioCaja, this.obtenerComercioPorNodo()[caja.id]?.tipoComercioId)
        : this.typeOfBusinessPayload('', tipoComercioCaja),
    };
  }

  private precargarTiposComercioArbol(): void {
    const niveles = new Set(
      this.aplanarArbolNegocio(this.arbolNegocioWizard)
        .map(nodo => this.nivelClientePorNodo(nodo))
    );
    niveles.forEach(nivel => this.cargarTiposComercioCatalogo(nivel));
  }

  private actualizarTipoComercioIdsGuardados(tipos: Array<{ id: number; nombre: string }>): void {
    const idsPorNombre = Object.fromEntries(tipos.map(tipo => [tipo.nombre, tipo.id]));
    const comercio = this.obtenerComercioPorNodo();
    let cambio = false;

    Object.entries(comercio).forEach(([nodoId, item]) => {
      const id = idsPorNombre[item.tipoComercio];
      if (!id || item.tipoComercioId === id) return;
      comercio[nodoId] = { ...item, tipoComercioId: id };
      cambio = true;
    });

    if (cambio) {
      this.arbolNegocioForm.controls.comercioPorNodo.setValue(JSON.stringify(comercio), { emitEvent: false });
    }
  }

  private construirDocumentosPayload(nodoId: string, tipoComercio: string): any[] {
    const documentosNodo = this.documentosPorNodo[this.nodoFuenteDocumentosId(nodoId)] ?? this.documentosPorNodo[this.arbolNegocioForm.controls.nodoSeleccionado.value] ?? {};
    const datosNodo = this.obtenerDatosPorSucursal()[nodoId] ?? this.datosForm.getRawValue();
    const reglas = this.obtenerReglasDocumentos(tipoComercio, datosNodo['tipoPersona'], nodoId);
    return reglas
      .map(regla => {
        return this.documentoDesdeRegla(regla, tipoComercio, datosNodo['tipoPersona']);
      })
      .filter((documento): documento is DocumentoRequerido => !!documento)
      .map(documento => {
      const guardado = documentosNodo[documento.numero];
      const archivo = guardado?.archivo;
      return {
        number: documento.numero,
        name: documento.nombre,
        required: documento.obligatorio,
        fileName: guardado?.archivoNombre || archivo?.name || '',
        size: archivo?.size ?? null,
        type: archivo?.type || '',
        hasFile: !!archivo,
      };
    });
  }

  private codigoRegimenFiscal(valor: unknown): string {
    const regimen = this.valorTexto(valor);
    return regimen ? this.regimenFiscalService.codigoParaPreregistro(regimen) : '';
  }

  private tipoPersonaPayload(valor: unknown): string {
    const tipo = this.valorTexto(valor).toLowerCase();
    if (tipo.includes('jur') || tipo.includes('moral') || tipo === 'pm') return 'PM';
    if (tipo.includes('natural') || tipo.includes('fisica') || tipo.includes('física') || tipo === 'pf') return 'PF';
    return '';
  }

  private valorTexto(valor: unknown): string {
    return typeof valor === 'string' ? valor.trim() : '';
  }

  private codigoGiroValido(valor: unknown): boolean {
    return /^\d+$/.test(String(valor ?? '').trim()) && Number.isSafeInteger(Number(valor)) && Number(valor) > 0;
  }

  private valorNumero(valor: unknown, fallback = 0): number {
    const numero = Number(valor);
    return Number.isFinite(numero) ? numero : fallback;
  }

  private combinarPreferirLlenos(
    guardado: Record<string, string | boolean>,
    actual: Record<string, string | boolean>
  ): Record<string, string | boolean> {
    const combinado = { ...guardado };
    Object.entries(actual).forEach(([clave, valor]) => {
      if (typeof valor === 'boolean' || this.valorTexto(valor)) {
        combinado[clave] = valor;
      }
    });
    return combinado;
  }

  private primerPasoInvalido(): PasoWizard | null {
    if (this.afiliacionForm.invalid) return 0;
    if (this.comercioForm.invalid) return 1;
    if (this.requiereArbolNegocio() && this.arbolNegocioForm.invalid) return 7;
    if (!this.pasoGeneralesDebeSaltarse && this.datosForm.invalid) return 2;
    if (this.mostrarPasoAccesos && this.accesosForm.invalid) return 3;
    if (this.mostrarCuentaLiquidacion && this.liquidacionForm.invalid) return 4;
    return null;
  }

  private primerNodoPendienteArbol(): NodoArbolNegocio | undefined {
    return this.nodosCapturablesParaFlujo().find(nodo => !this.nodoArbolCompletado(nodo.id));
  }

  private informarPendienteNodo(nodo: NodoArbolNegocio): void {
    if (!nodo) return;
    let requisito = 'guardado de datos pendiente de confirmación';
    if (this.guardadoNodoConfirmado(nodo.id)) {
      const paso = nodo.id === this.arbolNegocioForm.controls.nodoSeleccionado.value
        ? this.pasosVisibles.find(item => !this.pasoTieneDatosValidos(item.numero)) : undefined;
      const form = paso?.numero === 1 ? this.comercioForm : paso?.numero === 2 ? this.datosForm
        : paso?.numero === 3 ? this.accesosForm : paso?.numero === 4 ? this.liquidacionForm : undefined;
      const campos = form ? Object.entries(form.controls).filter(([, control]) => control.enabled
        && (control.invalid || (control.hasValidator(Validators.required) && !String(control.value ?? '').trim())))
        .map(([nombre]) => nombre).join(', ') : '';
      const documentos = paso?.numero === 5 ? this.documentosVisibles.filter(doc => doc.obligatorio && !doc.archivo && !doc.archivoNombre)
        .map(doc => doc.nombre).join(', ') : '';
      requisito = paso ? `paso ${paso.numero}: ${campos || documentos || 'información obligatoria inválida o incompleta'}`
        : 'documentos pendientes de confirmación';
    }
    this.mostrarErrorPreRegistro(`${nodo.nombre}: ${requisito}.`);
  }

  private hayNodoSiguienteArbol(): boolean {
    const nodos = this.nodosCapturablesParaFlujo();
    const actualId = this.arbolNegocioForm.controls.nodoSeleccionado.value || nodos[0]?.id || 'sucursal-1';
    const actualIndex = nodos.findIndex(nodo => nodo.id === actualId);
    return actualIndex >= 0 && actualIndex < nodos.length - 1;
  }

  // ── Resumen ───────────────────────────────────────────────────────────────────
  resumenPaso(paso: number): string {
    switch (paso) {
      case 1: {
        const nivel = this.comercioForm.value.nivel;
        const tipo = this.comercioForm.value.tipoComercio;
        const esSinTipo = ['Referenciador', 'Comisionista'].includes(nivel ?? '');

        if (!nivel) return 'Descripción del comercio pendiente';
        return esSinTipo ? nivel : `${nivel} · ${tipo || 'Tipo pendiente'}`;
      }
      case 2: return this.datosForm.value.razonSocial || this.datosForm.value.rfc
        ? `${this.datosForm.value.razonSocial || 'Razón social pendiente'} · ${this.datosForm.value.rfc || 'NIT pendiente'}`
        : 'Datos generales pendientes';
      case 3: return `Modo ${this.accesosForm.value.modoReserva || 'sin definir'} · ${this.accesosForm.value.cajasTPV || '1'} caja(s)`;
      case 4: return this.datosBeneficiarioIgualComercio
        ? 'Beneficiario sincronizado con el comercio'
        : `${this.liquidacionForm.value.nombreBeneficiario || 'Beneficiario pendiente'} · ${this.liquidacionForm.value.tipoCuenta || 'Cuenta pendiente'}`;
      case 5: return `${this.documentosCargados} de ${this.documentosVisibles.length} documentos cargados`;
      default: return 'Paso pendiente';
    }
  }

  esInvalido(formulario: 'afiliacion' | 'comercio' | 'datos' | 'accesos' | 'liquidacion' | 'comisionista', campo: string): boolean {
    const map: Record<string, any> = {
      afiliacion: this.afiliacionForm,
      comercio: this.comercioForm,
      datos: this.datosForm,
      accesos: this.accesosForm,
      liquidacion: this.liquidacionForm,
      comisionista: this.comisionistaForm,
    };
    const control = map[formulario]?.get(campo);
    return !!(control?.invalid && control.touched);
  }

  // ── Archivos ──────────────────────────────────────────────────────────────────
  seleccionarArchivo(event: Event, documento: DocumentoRequerido): void {
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;
    if (archivo.size === 0 || archivo.size > this.maximoBytesDocumento) {
      const enMB = (bytes: number) => new Intl.NumberFormat('es-MX', { maximumFractionDigits: 6 }).format(bytes / (1024 * 1024));
      const maximo = enMB(this.maximoBytesDocumento);
      this.errorPesoArchivo = archivo.size === 0
        ? { titulo: 'El archivo está vacío', mensaje: `El documento seleccionado pesa 0 MB. Selecciona un archivo con contenido, mayor de 0 bytes y de hasta ${maximo} MB.` }
        : { titulo: 'El archivo es demasiado pesado', mensaje: `El documento seleccionado pesa ${enMB(archivo.size)} MB. El tamaño máximo permitido es de ${maximo} MB. Reduce el tamaño del archivo e inténtalo nuevamente` };
      input.value = '';
      return;
    }
    const esImagen = this.esDocumentoImagen(documento);
    const tiposPermitidos = esImagen ? ['image/png', 'image/jpeg'] : ['application/pdf'];
    const valido = tiposPermitidos.includes(archivo.type);
    if (!valido) {
      documento.archivo = undefined; documento.archivoNombre = undefined;
      input.value = ''; this.archivosInvalidos = true; return;
    }
    this.invalidarGuardadoNodo(this.nodoDocumentosActualId(), true);
    documento.archivo = archivo; documento.archivoNombre = archivo.name;
    this.archivosInvalidos = false;
    this.guardarDocumentoNodoActual(documento);
    this.guardarBorradorSilencioso();
  }

  private esDocumentoImagen(documento: DocumentoRequerido): boolean {
    return documento.nombre.trim().toLowerCase().startsWith('imagen');
  }

  // ── Comisionista ──────────────────────────────────────────────────────────────
  guardarComisionista(): void {
    this.comisionistaForm.markAllAsTouched();
    const val = this.comisionistaForm.getRawValue();
    if (val.tipo === 'existente') {
      if (!val.afiliacion.trim()) {
        this.comisionistaForm.controls.afiliacion.setErrors({ required: true });
        this.comisionistaForm.controls.afiliacion.markAsTouched(); return;
      }
      this.comercioForm.patchValue({ afiliacionComisionista: val.afiliacion });
    } else {
      if (this.comisionistaForm.invalid) return;
      const nombre = [val.nombre, val.paterno, val.materno].filter(Boolean).join(' ');
      this.comercioForm.patchValue({ afiliacionComisionista: `Nuevo: ${nombre || 'comisionista'}` });
    }
    this.mostrarComisionista = false;
    this.guardarBorradorSilencioso();
  }

  // ── Ayuda / flujo ─────────────────────────────────────────────────────────────
  abrirAyuda(): void { this.mostrarAyuda = true; }
  cerrarAyuda(): void { this.mostrarAyuda = false; }

  reiniciarFlujo(): void {
    this.transicionDocumentalConfirmada = false;
 if (this.enviandoPreRegistro || this.altaIntentada) {
  return;
}
    
    this.invalidarComprobanteAfiliacion();
    this.documentosPorNodo = {};
    this.referrerNodeId = null;
    this.pasoActual = 0; this.pasosCompletados.clear();
    this.registroTerminado = false; this.archivosInvalidos = false;
    this.borradorGuardado = false; this.mostrarAyuda = false;
    this.mostrarComisionista = false;

    this.afiliacionForm.reset({ afiliacion: '' });
    this.comercioForm.reset({ nivel: '', tipoComercio: '', tipoComercioId: 0, afiliacionComisionista: '' });
    this.arbolNegocioForm.reset({ numeroEntidades: '1', numeroSucursales: '1', numeroCajas: '1', ubicacionSeleccionada: '', nivelSeleccionado: '', sucursalesPorEntidad: '', cajasPorSucursal: '', nombresArbol: '', nodosColapsados: '', nodosCompletados: '', nodoSeleccionado: '', datosPorSucursal: '', comercioPorNodo: '', accesosPorSucursal: '' });
    this.tipoNegocioSeleccionado = undefined;
    this.comisionistaForm.reset({ tipo: 'existente', afiliacion: '', correo: '', confirmarCorreo: '', telefono: '', nombre: '', paterno: '', materno: '', rfc: '' });
    this.datosForm.reset({ razonSocial: '', nombreComercial: '', rfc: '', regimenFiscal: '', giroComercial: '', descripcionGiro: '', mcc: '', mismaInfoAcceso: false, mismaInfoAccesoRepresentante: false, nombreAcceso: '', apellidoPaternoAcceso: '', apellidoMaternoAcceso: '', nombre: '', apellidoPaterno: '', apellidoMaterno: '', curp: '', actividad: '', actividadId: '', tipoPersona: '', correo: '', telefono: '', departamento: '', ciudad: '', direccionComercial: '', nombreContactoComercial: '', apellidoPaternoContactoComercial: '', apellidoMaternoContactoComercial: '' });
    this.accesosForm.reset({ modoReserva: 'NINGUNO', cajasTPV: '1', tieneSupervisor: 'si', reservaSplit: '', adminNombre: '', adminPaterno: '', adminMaterno: '', adminCorreo: '', adminConfirmarCorreo: '', adminTelefono: '', perfilReservaNombre: '', perfilReservaPaterno: '', perfilReservaMaterno: '', perfilReservaCorreo: '', perfilReservaConfirmarCorreo: '', perfilReservaTelefono: '', pinAdministrador: '', pinCorreo: '', pinConfirmarCorreo: '', pinContrasena: '' });
    this.liquidacionForm.reset({ cuentaFueraRed: 'no', digitoVerificador: '', tipoPersonaBeneficiario: 'fisica', beneficiarioIgualComercio: false, nombreBeneficiario: '', apellidoPaternoBeneficiario: '', apellidoMaternoBeneficiario: '', correoBeneficiario: '', direccionBeneficiario: '', rfcBeneficiario: '', actividadBeneficiario: '', giroBeneficiario: '',tipoCuenta: 'CLABE', cuentaClabe: '', nombreBanco: '', direccionBanco: '', telefonoBanco: '', emailBanco: '' });
    this.documentos.forEach(d => { d.archivo = undefined; d.archivoNombre = undefined; });
    this.documentosSucursalMismaEntidad = {};
    this.actualizarValidadoresAccesos('NINGUNO');
    this.actualizarEstadoLiquidacion(false);
    try { localStorage.removeItem(this.draftKey); } catch { /* no-op */ }
  }

  // ── Borrador ──────────────────────────────────────────────────────────────────
  guardarBorrador(): void {
    this.guardarBorradorSilencioso();
    this.borradorGuardado = true;
    setTimeout(() => (this.borradorGuardado = false), 2200);
  }



  private guardarBorradorSilencioso(): void {
    try {
      this.guardarCapturaNodoActual();
      const payload = this.registroTerminado ? this.construirPayloadPreRegistro() : undefined;
      const payloadJson = payload ? JSON.stringify(payload, null, 2) : undefined;
      localStorage.setItem(this.draftKey, JSON.stringify({
        pasoActual: this.pasoActual,
        pasosCompletados: [...this.pasosCompletados],
        registroTerminado: this.registroTerminado,
        afiliacion: this.afiliacionForm.getRawValue(),
        referrerNodeId: this.referrerNodeId,
        comercio: this.comercioForm.getRawValue(),
        arbolNegocio: this.arbolNegocioForm.getRawValue(),
        comisionista: this.comisionistaForm.getRawValue(),
        datos: this.datosForm.getRawValue(),
        accesos: this.accesosForm.getRawValue(),
        liquidacion: this.liquidacionForm.getRawValue(),
        documentos: this.documentos.map(d => ({ numero: d.numero, archivoNombre: d.archivoNombre })),
        documentosSucursalMismaEntidad: this.documentosSucursalMismaEntidad,
        documentosPorNodo: Object.fromEntries(Object.entries(this.documentosPorNodo).map(([id, docs]) =>
          [id, Object.fromEntries(Object.entries(docs).map(([numero, doc]) => [numero, { archivoNombre: doc.archivoNombre }]))])),
        payload,
        payloadJson,
      } as BorradorPreRegistro));
    } catch { /* no-op */ }
  }

  private cargarBorrador(): void {
    try {
      const raw = localStorage.getItem(this.draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw) as Partial<BorradorPreRegistro>;
      if (!draft) return;
      if (draft.afiliacion) this.afiliacionForm.patchValue(draft.afiliacion);
      // Un borrador legacy no es fuente de referencias ni comprobantes del BFF.
      this.invalidarComprobanteAfiliacion();
      if (draft.comercio) {
        this.comercioForm.patchValue(draft.comercio);
        if (draft.comercio.nivel === 'Caja') {
          this.comercioForm.patchValue({
            tipoComercio: 'Cuenta Terminal Pin Rapido',
            tipoComercioId: this.typeOfBusinessPayload('', 'Cuenta Terminal Pin Rapido'),
          }, { emitEvent: false });
        }
      }
      if (draft.arbolNegocio) this.arbolNegocioForm.patchValue(draft.arbolNegocio);
      if (draft.comisionista) this.comisionistaForm.patchValue(draft.comisionista);
      if (draft.datos) this.datosForm.patchValue(draft.datos as any);
      if (draft.accesos) this.accesosForm.patchValue(draft.accesos as any);
      if (draft.liquidacion) {
      const tipoAnterior = draft.liquidacion['tipoCuenta'];
      const cuentaAnterior = draft.liquidacion['cuentaClabe'];

       this.liquidacionForm.patchValue({
       ...draft.liquidacion,
       tipoCuenta: 'CLABE',
       cuentaClabe: tipoAnterior === 'CLABE'
       ? String(cuentaAnterior ?? '').replace(/\D/g, '').slice(0, 18)
       : ''
      } as any);

  this.actualizarValidadorCuentaLiquidacion('CLABE');
}
      this.documentosSucursalMismaEntidad = draft.documentosSucursalMismaEntidad ?? {};
      this.documentosPorNodo = draft.documentosPorNodo ?? {};
      this.documentos.forEach(d => {
        const saved = draft.documentos?.find(s => s.numero === d.numero);
        d.archivoNombre = saved?.archivoNombre;
        d.archivo = undefined;
      });
      this.pasoActual = (draft.pasoActual ?? 0) as PasoWizard;
      if (this.pasoActual === 3 && !this.mostrarPasoAccesos) {
        this.pasoActual = this.mostrarCuentaLiquidacion ? 4 : this.mostrarPasoDocumentos ? 5 : 2;
      }
      this.pasosCompletados = new Set(draft.pasosCompletados ?? []);
      this.registroTerminado = draft.registroTerminado ?? false;
     this.nombreComercioRegistrado = draft.registroTerminado && draft.payload
        ? this.nombreComercioDelNodoPadre(draft.payload)
        : '';
      if (this.registroTerminado) { this.pasoActual = 5; this.pasosCompletados.add(5); }
      this.actualizarValidadoresAccesos(this.accesosForm.controls.modoReserva.value as ModoReserva);
      this.actualizarEstadoLiquidacion(this.liquidacionForm.controls.beneficiarioIgualComercio.value);
      if (this.datosBeneficiarioIgualComercio) this.sincronizarBeneficiarioDesdeComercio();
      this.tipoNegocioSeleccionado = this.buscarTipoNegocioDesdeComercio();
    } catch {
      try { localStorage.removeItem(this.draftKey); } catch { /* no-op */ }
    }
  }

  private requiereArbolNegocio(tipo = this.tipoNegocioSeleccionado): boolean {
    const tipoComercio = tipo?.tipoComercio ?? this.comercioForm.controls.tipoComercio.value;
    return ['Sucursales Únicas', 'Sucursales de Grupo', 'Empresa Holding', 'Empresa Grupo'].includes(tipoComercio);
  }

  private requierePantallaArbolNegocio(tipo = this.tipoNegocioSeleccionado): boolean {
    return this.requiereArbolNegocio(tipo);
  }

  private numeroEntero(valor: string, minimo: number): number {
    const numero = Number(valor);
    return Number.isFinite(numero) && numero >= minimo ? Math.floor(numero) : minimo;
  }

  private formatearNumero(numero: number): string {
    return String(numero).padStart(2, '0');
  }

  private obtenerCajasPorSucursal(): Record<string, number> {
    const sucursales = this.numeroEntero(this.arbolNegocioForm.controls.numeroSucursales.value, 1);
    const cajasBase = this.numeroEntero(this.arbolNegocioForm.controls.numeroCajas.value, 1);
    let cajas: Record<string, number> = {};

    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.cajasPorSucursal.value || '[]');
      if (Array.isArray(parsed)) {
        parsed.forEach((valor, index) => {
          cajas[String(index)] = Math.max(1, Math.floor(Number(valor) || cajasBase));
        });
      } else if (parsed && typeof parsed === 'object') {
        cajas = Object.fromEntries(
          Object.entries(parsed).map(([clave, valor]) => [clave, Math.max(1, Math.floor(Number(valor) || cajasBase))])
        );
      }
    } catch {
      cajas = {};
    }

    for (let index = 0; index < sucursales; index += 1) {
      cajas[String(index)] ??= cajasBase;
    }
    return cajas;
  }

  private sincronizarCajasPorSucursal(): void {
    this.guardarCajasPorSucursal(this.obtenerCajasPorSucursal());
  }

  private guardarCajasPorSucursal(cajas: Record<string, number>): void {
    this.arbolNegocioForm.controls.cajasPorSucursal.setValue(JSON.stringify(cajas), { emitEvent: false });
  }

  private obtenerSucursalesPorEntidad(): number[] {
    const entidades = this.numeroEntero(this.arbolNegocioForm.controls.numeroEntidades.value, 1);
    const sucursalesBase = this.numeroEntero(this.arbolNegocioForm.controls.numeroSucursales.value, 1);
    let sucursales: number[] = [];

    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.sucursalesPorEntidad.value || '[]');
      if (Array.isArray(parsed)) sucursales = parsed.map(valor => Math.max(1, Math.floor(Number(valor) || sucursalesBase)));
    } catch {
      sucursales = [];
    }

    while (sucursales.length < entidades) sucursales.push(sucursalesBase);
    return sucursales.slice(0, entidades);
  }

  private guardarSucursalesPorEntidad(sucursales: number[]): void {
    this.arbolNegocioForm.controls.sucursalesPorEntidad.setValue(JSON.stringify(sucursales), { emitEvent: false });
  }

  private crearEntidadArbol(entidadIndex: number, padreRuta = ''): NodoArbolNegocio {
    const entidadId = padreRuta ? `${padreRuta}-entidad-${entidadIndex + 1}` : `entidad-${entidadIndex + 1}`;
    const entidadNombre = this.nombreNodoArbol(entidadId, `Entidad ${this.formatearNumero(entidadIndex + 1)}`);
    const ruta = [padreRuta ? this.nombreNodoArbol(padreRuta, 'Sub Afiliado 01') : '', entidadNombre].filter(Boolean).join(' > ');
    const sucursales = this.obtenerSucursalesPorEntidad()[entidadIndex] ?? this.numeroEntero(this.arbolNegocioForm.controls.numeroSucursales.value, 1);
    return {
      id: entidadId,
      nombre: entidadNombre,
      nivel: 'entidad',
      ruta,
      hijos: Array.from({ length: sucursales }, (_, sucursalIndex) => this.crearSucursalArbol(sucursalIndex, entidadId, ruta)),
    };
  }

  private crearSucursalArbol(sucursalIndex: number, padreId = '', padreRuta = ''): NodoArbolNegocio {
    const sucursalId = padreId ? `${padreId}-sucursal-${sucursalIndex + 1}` : `sucursal-${sucursalIndex + 1}`;
    const sucursalNombre = this.nombreNodoArbol(sucursalId, `Sucursal ${this.formatearNumero(sucursalIndex + 1)}`);
    const ruta = [padreRuta, sucursalNombre].filter(Boolean).join(' > ');
    const cajasPorSucursal = this.obtenerCajasPorSucursal();
    const cajas = cajasPorSucursal[sucursalId] ?? cajasPorSucursal[String(sucursalIndex)] ?? 1;
    return {
      id: sucursalId,
      nombre: sucursalNombre,
      nivel: 'sucursal',
      ruta: ruta || sucursalNombre,
      hijos: Array.from({ length: cajas }, (_, cajaIndex) => {
       const cajaId = `${sucursalId}-caja-${cajaIndex + 1}`;

const datosSucursal = this.obtenerDatosPorSucursal()[sucursalId];

const nombreComercio = String(
  datosSucursal?.['nombreComercial']
  || datosSucursal?.['razonSocial']
  || ''
).trim();

const nombrePredeterminado = nombreComercio
  ? `CAJA ${nombreComercio} ${this.formatearNumero(cajaIndex + 1)}`
  : `Caja ${this.formatearNumero(cajaIndex + 1)}`;

const cajaNombre = this.nombreNodoArbol(cajaId, nombrePredeterminado);

        return {
          id: cajaId,
          nombre: cajaNombre,
          nivel: 'caja',
          ruta: [ruta || sucursalNombre, cajaNombre].filter(Boolean).join(' > '),
        };
      }),
    };
  }

  private aplanarArbolNegocio(nodos: NodoArbolNegocio[]): NodoArbolNegocio[] {
    return nodos.flatMap(nodo => [nodo, ...this.aplanarArbolNegocio(nodo.hijos ?? [])]);
  }

  private primerNodoCapturableArbol(): NodoArbolNegocio | undefined {
    return this.nodosCapturablesParaFlujo()[0];
  }

  private nodosCapturablesParaFlujo(): NodoArbolNegocio[] {
    const nodos = this.aplanarArbolNegocio(this.arbolNegocioWizard);
    return this.configuracionArbol.mostrarCajas
      ? nodos
      : nodos.filter(nodo => nodo.nivel !== 'caja');
  }

  private configurarArbolPorTipo(tipo: TipoNegocio): void {
    const config = this.configuracionArbol;
    this.arbolNegocioForm.patchValue({
      numeroEntidades: String(config.entidadesBase),
      numeroSucursales: String(config.sucursalesBase),
      numeroCajas: String(config.cajasBase),
      ubicacionSeleccionada: '',
      nivelSeleccionado: '',
      nodoSeleccionado: '',
      cajasPorSucursal: '',
      sucursalesPorEntidad: '',
      nombresArbol: '',
      nodosColapsados: '',
      nodosCompletados: '',
      nodosGuardados: '',
      nodosDocumentosGuardados: '',
      liquidacionPorNodo: '',
      datosPorSucursal: '',
      comercioPorNodo: '',
      accesosPorSucursal: '',
    }, { emitEvent: false });
  }

  nodoArbolCompletado(id: string): boolean {
    if (!this.guidsRegistrados[id] || !this.guardadoNodoConfirmado(id) || !this.obtenerNodosCompletados().includes(id)) return false;
    return id !== this.arbolNegocioForm.controls.nodoSeleccionado.value || this.nodoActualTieneDatosCompletos();
  }

  private calcularProgresoPreregistro(): number {
    const unidadesIniciales = 2; // afiliación + selección/configuración del paquete
    const nodos = this.mostrarArbolWizard ? this.nodosCapturablesParaFlujo() : [];
    const pasosPorNodo = this.pasosVisibles.length || 1;
    const agrupador = this.padreAgrupadorExento(this.arbolNegocioWizard[0]?.id);
    const pasosNodo = (nodo: NodoArbolNegocio) => {
      if (!agrupador) return pasosPorNodo;
      const tipo = this.obtenerComercioPorNodo()[nodo.id]?.tipoComercio || this.tipoComercioAutomaticoPorNodo(nodo);
      const persona = this.obtenerDatosPorSucursal()[nodo.id]?.['tipoPersona'];
      return 1 + Number(!!this.datosGeneralesPorTipo[tipo]?.length) + Number(this.obtenerReglasDocumentos(tipo, persona, nodo.id).length > 0);
    };
    const total = unidadesIniciales + (nodos.length ? nodos.reduce((sum, nodo) => sum + pasosNodo(nodo), 0) : pasosPorNodo);
    let completadas = 0;

    if (this.afiliacionForm.valid && this.pasoActual !== 0) completadas += 1;
    if (this.tipoNegocioSeleccionado || this.pasosCompletados.has(1)) completadas += 1;

    if (nodos.length) {
      nodos.forEach(nodo => {
        completadas += this.unidadesCompletadasNodo(nodo, pasosNodo(nodo));
      });
    } else {
      completadas += this.unidadesCompletadasFlujoActual(pasosPorNodo);
    }

    return (completadas / total) * 100;
  }

  private unidadesCompletadasNodo(nodo: NodoArbolNegocio, pasosPorNodo: number): number {
    if (this.nodoArbolCompletado(nodo.id)) return pasosPorNodo;

    const actualId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    if (nodo.id === actualId) return this.unidadesCompletadasFlujoActual(pasosPorNodo);

    const tipoComercio = this.obtenerComercioPorNodo()[nodo.id]?.tipoComercio || this.tipoComercioAutomaticoPorNodo(nodo);
    let unidades = 0;
    if (tipoComercio) unidades += 1;
    if (this.datosNodoCompletos(nodo.id, tipoComercio)) unidades += 1;
    if (this.mostrarPasoAccesos && this.accesosNodoCompletos(nodo.id)) unidades += 1;
    if (this.mostrarCuentaLiquidacion) unidades += this.pasosCompletados.has(4) ? 1 : 0;
    if ((this.padreAgrupadorExento(this.arbolNegocioWizard[0]?.id) ? !this.padreAgrupadorExento(nodo.id, tipoComercio) && nodo.nivel !== 'caja' : this.mostrarPasoDocumentos) && this.documentosNodoCompletos(nodo.id, tipoComercio)) unidades += 1;

    return Math.min(unidades, pasosPorNodo);
  }

  private unidadesCompletadasFlujoActual(pasosPorNodo: number): number {
    let unidades = 0;
    this.pasosVisibles.forEach(paso => {
      if (this.esPasoCompletado(paso.numero)) unidades += 1;
    });

    return Math.min(unidades, pasosPorNodo);
  }

  private datosNodoCompletos(id: string, tipoComercio: string): boolean {
    const datos = this.obtenerDatosPorSucursal()[id];
    if (!datos) return false;

    const tipoPersona = `${datos['tipoPersona'] || ''}`;
    const baseCampos = this.datosGeneralesPorTipo[tipoComercio] ?? [];
    const camposContactoPersona = this.tipoComercioMuestraRepresentante(tipoComercio, tipoPersona) ? [] : ['correo', 'telefono'];
    const camposRequeridos = (baseCampos.length ? Array.from(new Set([...baseCampos, ...camposContactoPersona])) : [])
      .filter(campo => !this.camposDinamicosOpcionales.includes(campo))
      .filter(campo => {
        if (tipoPersona === 'PF') return !['razonSocial', 'giroComercial', 'descripcionGiro', 'mcc'].includes(campo);
        if (tipoPersona === 'PM') return !['nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad'].includes(campo);
        return true;
      });
    if (!camposRequeridos.length) return true;

    const camposComerciales = [
      'codigoPostalComercial',
      'tipoVialidadComercial',
      'nombreVialidadComercial',
      'numeroExteriorComercial',
      'coloniaComercial',
      'localidadComercial',
      'municipioComercial',
      'entidadFederativaComercial',
      'entreCalleComercial',
      'yCalleComercial',
    ];

    const camposRequeridosFinales = tipoPersona === 'PF'
      ? Array.from(new Set([...camposRequeridos, 'actividadId']))
      : camposRequeridos;

    return [...camposRequeridosFinales, ...camposComerciales]
      .every(campo => `${datos[campo] || ''}`.trim().length > 0);
  }

  private tipoComercioMuestraRepresentante(tipoComercio: string, tipoPersona: string): boolean {
    return this.requiereDatosRepresentante(tipoComercio, tipoPersona);
  }

  private accesosNodoCompletos(id: string): boolean {
    return !!this.obtenerAccesosPorSucursal()[id];
  }

  private documentosNodoCompletos(id: string, tipoComercio: string): boolean {
    const datosNodo = this.obtenerDatosPorSucursal()[id] ?? this.datosForm.getRawValue();
    const reglas = this.obtenerReglasDocumentos(tipoComercio, datosNodo['tipoPersona'], id);
    if (!reglas.length) return this.padreAgrupadorExento(id, tipoComercio) || this.buscarNodoArbol(id)?.nivel === 'caja';
    const obligatorios = reglas.filter(regla => this.documentoDesdeRegla(regla, tipoComercio, datosNodo['tipoPersona'])?.obligatorio);

    const documentos = this.documentosPorNodo[this.nodoFuenteDocumentosId(id)] ?? {};
    return obligatorios.every(regla => !!documentos[regla.numero]?.archivoNombre || !!documentos[regla.numero]?.archivo);
  }

  nombreNodoArbol(id: string, respaldo: string): string {
    return this.obtenerNombresArbol()[id] || respaldo;
  }

  private obtenerNombresArbol(): Record<string, string> {
    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.nombresArbol.value || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  private obtenerNodosColapsados(): string[] {
    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.nodosColapsados.value || '[]');
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  private obtenerNodosCompletados(): string[] {
    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.nodosCompletados.value || '[]');
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
    } catch {
      return [];
    }
  }

  private marcarNodoActualCompletado(): void {
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    this.marcarNodoCompletado(nodoId);
  }

private marcarNodoCompletado(nodoId: string): void {
  const registroConfirmado =
    !!this.guidsRegistrados[nodoId] &&
    this.guardadoNodoConfirmado(nodoId);

  this.actualizarNodoCompletado(nodoId, registroConfirmado);
}

  private actualizarNodoCompletado(nodoId: string, completo: boolean): void {
    const completados = new Set(this.obtenerNodosCompletados());
    if (completo) completados.add(nodoId);
    else completados.delete(nodoId);
    this.arbolNegocioForm.controls.nodosCompletados.setValue(JSON.stringify([...completados]), { emitEvent: false });
  }

  private ultimoPasoVisible(): PasoWizard {
    return (this.pasosVisibles.at(-1)?.numero ?? 1) as PasoWizard;
  }

  private buscarNodoArbol(id: string): NodoArbolNegocio | undefined {
    if (!id) return undefined;
    return this.aplanarArbolNegocio(this.arbolNegocioWizard).find(nodo => nodo.id === id);
  }

  private guardarDatosSucursalActual(): void {
    if (!this.mostrarArbolWizard && !this.prospectoCreado) return;
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    this.aplicarTipoPersonaForzadaPorComercio(nodoId);
    if (this.prospectoCreado && this.datosForm.controls.mismoDomicilio.value) this.copiarDomicilioFiscal();
    const datos = this.obtenerDatosPorSucursal();
    const datosNodo = this.sincronizarRepresentanteDesdePersonaFisica(this.datosForm.getRawValue());
    datos[nodoId] = datosNodo;
    this.datosForm.patchValue(datosNodo as any, { emitEvent: false });
    this.arbolNegocioForm.controls.datosPorSucursal.setValue(JSON.stringify(datos), { emitEvent: false });
    this.actualizarNombreSucursalDesdeDatos(nodoId, datosNodo);
  }

  private guardarCapturaNodoActual(): void {
    if (!this.mostrarArbolWizard && !this.prospectoCreado) return;
    this.guardarComercioNodoActual();
    this.guardarDatosSucursalActual();
    if (this.pasoActual === 3) this.guardarAccesosNodoActual();
    if (this.pasoActual === 5) this.guardarDocumentosNodoActual();
    if (this.mostrarCuentaLiquidacion) {
      const valores = JSON.parse(this.arbolNegocioForm.controls.liquidacionPorNodo.value || '{}');
      valores[this.arbolNegocioForm.controls.nodoSeleccionado.value] = this.liquidacionForm.getRawValue();
      this.arbolNegocioForm.controls.liquidacionPorNodo.setValue(JSON.stringify(valores), { emitEvent: false });
    }
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value;
    if (nodoId) this.marcarNodoCompletado(nodoId);
  }

  private cargarCapturaNodo(nodoId: string): void {
    if (this.pasoActual === 2) this.cargarDatosSucursal(nodoId);
    if (this.pasoActual === 3) this.cargarAccesosNodo(nodoId);
    if (this.pasoActual === 5) this.cargarDocumentosNodo(nodoId);
  }

  private cargarCapturaNodoCompleta(nodoId: string): void {
    this.cargarDatosSucursal(nodoId);
    this.cargarAccesosNodo(nodoId);
    this.cargarDocumentosNodo(nodoId);
    const liquidaciones = JSON.parse(this.arbolNegocioForm.controls.liquidacionPorNodo.value || '{}');
    this.liquidacionForm.reset(liquidaciones[nodoId] ?? {}, { emitEvent: false });
    this.actualizarEstadoLiquidacion(this.liquidacionForm.controls.beneficiarioIgualComercio.value);
  }

  private cargarDatosSucursal(sucursalId: string): void {
    const datos = this.obtenerDatosPorSucursal()[sucursalId];
    this.datosForm.reset({ ...this.crearDatosGeneralesVacios(), ...(datos ?? {}) } as any, { emitEvent: false });
    this.aplicarTipoPersonaForzadaPorComercio(sucursalId);
    this.actualizarValidadoresDatos();
    this.actualizarEstadoInfoFiscalEntidad();
  }

  private obtenerDatosPorSucursal(): Record<string, Record<string, string | boolean>> {
    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.datosPorSucursal.value || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  private guardarComercioNodoActual(): void {
    if (!this.mostrarArbolWizard && !this.prospectoCreado) return;
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    const comercio = this.obtenerComercioPorNodo();
    const comercioActual = this.comercioForm.getRawValue();
    comercio[nodoId] = {
      ...comercioActual,
      tipoComercioId: this.typeOfBusinessPayload(nodoId, comercioActual.tipoComercio, comercioActual.tipoComercioId),
    };
    this.arbolNegocioForm.controls.comercioPorNodo.setValue(JSON.stringify(comercio), { emitEvent: false });
    this.guardarTipoPersonaAutomaticoPorComercio(nodoId, comercioActual.tipoComercio);
  }

  private guardarTipoPersonaAutomaticoPorComercio(nodoId: string, tipoComercio: string): void {
    const tipoPersona = this.tipoPersonaForzadaPorTexto(tipoComercio);
    if (!tipoPersona) return;

    const datos = this.obtenerDatosPorSucursal();
    datos[nodoId] = {
      ...(datos[nodoId] ?? {}),
      tipoPersona,
    };
    this.arbolNegocioForm.controls.datosPorSucursal.setValue(JSON.stringify(datos), { emitEvent: false });

    if (this.arbolNegocioForm.controls.nodoSeleccionado.value === nodoId) {
      this.datosForm.controls.tipoPersona.setValue(tipoPersona, { emitEvent: false });
      this.actualizarValidadoresDatos();
    }
  }

  private guardarComercioAutomaticoComercioUnico(): void {
    if (!this.esComercioUnico) return;
    const comercio = this.obtenerComercioPorNodo();

    this.aplanarArbolNegocio(this.arbolNegocioWizard).forEach(nodo => {
      const nivel = this.nivelClientePorNodo(nodo);
      const tipoComercio = this.tipoComercioAutomaticoPorNodo(nodo);
      comercio[nodo.id] = {
        nivel,
        tipoComercio,
        tipoComercioId: this.typeOfBusinessPayload(nodo.id, tipoComercio),
        afiliacionComisionista: this.comercioForm.controls.afiliacionComisionista.value,
      };
    });

    this.arbolNegocioForm.controls.comercioPorNodo.setValue(JSON.stringify(comercio), { emitEvent: false });
  }

  private obtenerComercioPorNodo(): Record<string, { nivel: string; tipoComercio: string; tipoComercioId?: number; afiliacionComisionista: string }> {
    if (this.contextoAlta) return this.contextoAlta.comercios;
    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.comercioPorNodo.value || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      for (const comercio of Object.values(parsed) as Array<{ nivel: string; tipoComercio: string; tipoComercioId: number }>) {
        if (comercio.nivel !== 'Caja') continue;
        comercio.tipoComercio = 'Cuenta Terminal Pin Rapido';
        comercio.tipoComercioId = this.typeOfBusinessPayload('', comercio.tipoComercio);
      }
      return parsed;
    } catch {
      return {};
    }
  }

  private nivelClientePorNodo(nodo: NodoArbolNegocio): string {
    if (nodo.nivel === 'sub-afiliado') return 'Sub Afiliado';
    if (nodo.nivel === 'entidad') return 'Entidad';
    if (nodo.nivel === 'sucursal') return 'Sucursal';
    return 'Caja';
  }

  private tipoComercioAutomaticoPorNodo(nodo: NodoArbolNegocio): string {
    if (nodo.nivel === 'caja') return 'Cuenta Terminal Pin Rapido';
    const tipoForzado = this.tipoComercioForzadoPorEntidad(nodo);
    if (tipoForzado) return tipoForzado;
    if (nodo.nivel === 'sub-afiliado') return 'Empresa Holding';
    if (nodo.nivel === 'sucursal') return this.tipoSucursalInicial(nodo);
    if (!this.esComercioUnico) return '';
    return this.tipoNegocioSeleccionado?.tipoComercio || 'Sucursales Únicas';
  }

  private esDescripcionComercioAutomatica(nodo: NodoArbolNegocio): boolean {
    const tipoComercio = this.tipoComercioAutomaticoPorNodo(nodo);
    const campos = this.datosGeneralesPorTipo[tipoComercio] ?? [];
    if (campos.includes('tipoPersona')) return false;
    return nodo.nivel === 'sub-afiliado' && tipoComercio === 'Empresa Holding';
  }

  private tipoComercioForzadoPorEntidad(nodo: NodoArbolNegocio): string {
    return '';
  }

  private tipoComercioEfectivoActual(): string {
    const nivel = this.comercioForm.getRawValue().nivel;
    if (['Referenciador', 'Comisionista'].includes(nivel)) return nivel;
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value;
    const tipoNodo = nodoId ? this.obtenerComercioPorNodo()[nodoId]?.tipoComercio : '';
    if (tipoNodo) return this.valorTexto(tipoNodo);
    return this.valorTexto(this.comercioForm.getRawValue().tipoComercio);
  }

  private requiereRepresentantePorTipo(tipoComercio: string): boolean {
    if (this.tiposCaja.includes(tipoComercio)) return false;
    if (this.tiposSinRepresentante.includes(tipoComercio)) return false;
    return this.tiposConRepresentante.includes(tipoComercio);
  }

  private requiereDatosRepresentante(tipoComercio: string, tipoPersona: unknown): boolean {
    if (!this.requiereRepresentantePorTipo(tipoComercio)) return false;
    if (this.tipoPersonaPayload(tipoPersona) === 'PF') return false;
    return true;
  }

  private copiarInfoFiscalDesdeEntidad(): void {
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    const entidad = nodo ? this.buscarEntidadPadre(nodo.id) : undefined;
    if (!entidad) return;

    const datosEntidad = this.obtenerDatosPorSucursal()[entidad.id];
    if (!datosEntidad) return;
    const tipoPersonaEntidad = this.tipoPersonaPayload(datosEntidad['tipoPersona']);
    const tipoPersonaActual = this.tipoPersonaPayload(this.datosForm.controls.tipoPersona.value);
    const camposCopiables = tipoPersonaEntidad && tipoPersonaActual && tipoPersonaEntidad !== tipoPersonaActual
      ? this.camposInfoFiscalCompartidaPersona
      : this.camposInfoFiscalEntidad;

    const valores = Object.fromEntries(
      camposCopiables
        .filter(campo => typeof datosEntidad[campo] === 'boolean' || this.valorTexto(datosEntidad[campo]) || this.valorNumero(datosEntidad[campo]) > 0)
        .map(campo => [campo, datosEntidad[campo] ?? ''])
    );
    this.datosForm.patchValue(valores as any, { emitEvent: false });
    if (nodo) this.aplicarTipoPersonaForzadaPorComercio(nodo.id);
  }

  private limpiarInfoFiscalEntidad(): void {
    const valores = Object.fromEntries(
      this.camposInfoFiscalEntidad.filter(campo => campo !== 'tipoPersona').map(campo => {
        const actual = this.datosForm.get(campo)?.value;
        return [campo, typeof actual === 'boolean' ? false : ''];
      })
    );
    this.datosForm.patchValue(valores as any, { emitEvent: false });
  }

  private buscarEntidadPadre(nodoId: string): NodoArbolNegocio | undefined {
    const match = nodoId.match(/^(.*entidad-\d+)/);
    return match ? this.buscarNodoArbol(match[1]) : undefined;
  }

  private esNodoSucursalActualConEntidad(): boolean {
    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    return nodo?.nivel === 'sucursal' && !!this.buscarEntidadPadre(nodo.id);
  }

  private aplicarTipoPersonaForzadaPorComercio(nodoId: string): void {
    const tipoPersona = this.tipoPersonaForzadaPorComercio(nodoId);
    if (!tipoPersona) return;

    this.datosForm.controls.tipoPersona.setValue(tipoPersona, { emitEvent: false });
  }

  private aplicarTipoPersonaPorTipoComercio(tipoComercio: string): void {
    const tipoPersona = this.tipoPersonaForzadaPorTexto(tipoComercio);
    if (!tipoPersona) return;

    this.datosForm.controls.tipoPersona.setValue(tipoPersona, { emitEvent: false });
    this.actualizarValidadoresDatos();
  }

  private tipoPersonaForzadaPorComercio(nodoId: string): string {
    const nodo = this.buscarNodoArbol(nodoId);
    if (!nodo) return '';

    const comercio = this.obtenerComercioPorNodo();
    const esNodoActual = this.arbolNegocioForm.controls.nodoSeleccionado.value === nodo.id;
    const tipoComercio = this.valorTexto(
      this.tipoComercioForzadoPorEntidad(nodo)
      || comercio[nodo.id]?.tipoComercio
      || (esNodoActual ? this.comercioForm.controls.tipoComercio.value : '')
      || this.tipoComercioAutomaticoPorNodo(nodo)
    );

    return this.tipoPersonaForzadaPorTexto(tipoComercio);
  }

  private tipoPersonaForzadaPorTexto(tipoComercio: string): string {
    const tipo = tipoComercio.toLowerCase();
    if (tipo === 'empresa holding') return 'PM';
    if (tipo.includes('persona física') || tipo.includes('persona fisica')) return 'PF';

    return '';
  }

  private sincronizarRepresentanteDesdePersonaFisica(datos: Record<string, string | boolean>, tipoComercioActual?: string): Record<string, string | boolean> {
    if (`${datos['tipoPersona'] || ''}` !== 'PF') return datos;

    const nodo = this.buscarNodoArbol(this.arbolNegocioForm.controls.nodoSeleccionado.value);
    const tipoComercio = this.valorTexto(
      tipoComercioActual
      || (nodo ? this.obtenerComercioPorNodo()[nodo.id]?.tipoComercio : '')
      || this.comercioForm.controls.tipoComercio.value
    );
    if (!this.requiereDatosRepresentante(tipoComercio, datos['tipoPersona']) && tipoComercio !== 'Persona Física') return datos;

    return {
      ...datos,
      nombreRepresentante: datos['nombre'] || '',
      apellidoPaternoRepresentante: datos['apellidoPaterno'] || '',
      apellidoMaternoRepresentante: datos['apellidoMaterno'] || '',
    };
  }
private actualizarEstadoInfoFiscalEntidad(): void {
  this.camposInfoFiscalEntidad.forEach(campo => {
    const control = this.datosForm.get(campo);
    if (!control) return;

    if (
      campo === 'tipoPersona' &&
      this.tipoPersonaForzadaPorTexto(this.tipoComercioEfectivoActual())
    ) {
      control.disable({ emitEvent: false });
    } else {
      control.enable({ emitEvent: false });
    }
  });
}


  private guardarAccesosNodoActual(): void {
    if (!this.mostrarArbolWizard) return;
    const nodoId = this.arbolNegocioForm.controls.nodoSeleccionado.value || this.primerNodoCapturableArbol()?.id || 'sucursal-1';
    const accesos = this.obtenerAccesosPorSucursal();
    accesos[nodoId] = this.accesosForm.getRawValue();
    this.arbolNegocioForm.controls.accesosPorSucursal.setValue(JSON.stringify(accesos), { emitEvent: false });
  }

  private cargarAccesosNodo(nodoId: string): void {
    const accesos = this.obtenerAccesosPorSucursal()[nodoId];
    this.accesosForm.reset((accesos ?? {
      modoReserva: 'NINGUNO',
      cajasTPV: '1',
      tieneSupervisor: 'si',
      reservaSplit: '',
      adminNombre: '',
      adminPaterno: '',
      adminMaterno: '',
      adminCorreo: '',
      adminConfirmarCorreo: '',
      adminTelefono: '',
      perfilReservaNombre: '',
      perfilReservaPaterno: '',
      perfilReservaMaterno: '',
      perfilReservaCorreo: '',
      perfilReservaConfirmarCorreo: '',
      perfilReservaTelefono: '',
      pinAdministrador: '',
      pinCorreo: '',
      pinConfirmarCorreo: '',
      pinContrasena: '',
    }) as any, { emitEvent: false });
    this.actualizarValidadoresAccesos(this.accesosForm.controls.modoReserva.value as ModoReserva);
  }

  private obtenerAccesosPorSucursal(): Record<string, Record<string, string | boolean>> {
    try {
      const parsed = JSON.parse(this.arbolNegocioForm.controls.accesosPorSucursal.value || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  private guardarDocumentosNodoActual(): void {
    const nodoId = this.nodoDocumentosActualId();
    if (this.documentosSucursalMismaEntidad[nodoId] && this.puedeUsarDocumentacionEntidad(nodoId)) {
      const entidadId = this.nodoEntidadDocumentosActualId();
      this.documentosPorNodo[nodoId] = { ...(this.documentosPorNodo[entidadId] ?? {}) };
      return;
    }
    if (this.documentosSucursalMismaEntidad[nodoId]) {
      delete this.documentosSucursalMismaEntidad[nodoId];
      delete this.documentosPorNodo[nodoId];
    }

    this.documentosPorNodo[nodoId] = Object.fromEntries(
      this.documentosVisibles.map(documento => [documento.numero, {
        archivo: documento.archivo,
        archivoNombre: documento.archivoNombre,
      }])
    );
  }

  private guardarDocumentoNodoActual(documento: DocumentoRequerido): void {
    const nodoId = this.nodoDocumentosActualId();
    if (this.documentosSucursalMismaEntidad[nodoId]) return;

    this.documentosPorNodo[nodoId] = {
      ...(this.documentosPorNodo[nodoId] ?? {}),
      [documento.numero]: {
        archivo: documento.archivo,
        archivoNombre: documento.archivoNombre,
      },
    };
  }

  private cargarDocumentosNodo(nodoId: string): void {
    const documentos = this.documentosPorNodo[this.nodoFuenteDocumentosId(nodoId)] ?? {};
    this.documentos.forEach(documento => {
      const guardado = documentos[documento.numero];
      documento.archivo = guardado?.archivo;
      documento.archivoNombre = guardado?.archivoNombre;
    });
    this.archivosInvalidos = false;
  }

  alternarMismaDocumentacionEntidad(usarMismaDocumentacion: boolean): void {
    const nodoId = this.nodoDocumentosActualId();
    if (!this.mostrarMismaDocumentacionEntidad) return;

    if (usarMismaDocumentacion) {
      this.documentosSucursalMismaEntidad[nodoId] = true;
      const entidadId = this.nodoEntidadDocumentosActualId();
      this.documentosPorNodo[nodoId] = { ...(this.documentosPorNodo[entidadId] ?? {}) };
    } else {
      delete this.documentosSucursalMismaEntidad[nodoId];
      delete this.documentosPorNodo[nodoId];
    }

    this.cargarDocumentosNodo(nodoId);
    this.guardarBorradorSilencioso();
  }

  private nodoDocumentosActualId(): string {
    if (!this.mostrarArbolWizard) return 'preregistro';
    return this.arbolNegocioForm.controls.nodoSeleccionado.value
      || this.primerNodoCapturableArbol()?.id
      || 'sucursal-1';
  }

  private nodoFuenteDocumentosActualId(): string {
    return this.nodoFuenteDocumentosId(this.nodoDocumentosActualId());
  }

  private nodoFuenteDocumentosId(nodoId: string): string {
    return this.documentosSucursalMismaEntidad[nodoId] && this.puedeUsarDocumentacionEntidad(nodoId)
      ? this.nodoEntidadDocumentosId(nodoId)
      : nodoId;
  }

  private puedeUsarDocumentacionEntidad(nodoId: string): boolean {
    const nodo = this.buscarNodoArbol(nodoId);
    if (nodo?.nivel !== 'sucursal') return false;

    const entidadId = this.nodoEntidadDocumentosId(nodoId);
    if (entidadId === nodoId || this.padreAgrupadorExento(entidadId)) return false;

    const datosPorNodo = this.obtenerDatosPorSucursal();
    const datosEntidad = datosPorNodo[entidadId];
    const datosSucursal = datosPorNodo[nodoId] ?? (
      this.arbolNegocioForm.controls.nodoSeleccionado.value === nodoId
        ? this.datosForm.getRawValue()
        : undefined
    );
    const tipoPersonaEntidad = this.tipoPersonaPayload(datosEntidad?.['tipoPersona']);
    const tipoPersonaSucursal = this.tipoPersonaPayload(datosSucursal?.['tipoPersona']);

    return !!tipoPersonaEntidad && !!tipoPersonaSucursal && tipoPersonaEntidad === tipoPersonaSucursal;
  }

  private nodoEntidadDocumentosActualId(): string {
    return this.nodoEntidadDocumentosId(this.nodoDocumentosActualId());
  }

  private nodoEntidadDocumentosId(nodoId: string): string {
    const nodo = this.buscarNodoArbol(nodoId);
    if (nodo?.nivel === 'entidad') return nodo.id;
    const entidad = this.aplanarArbolNegocio(this.arbolNegocioWizard).find(item =>
      item.nivel === 'entidad' && (item.hijos ?? []).some(sucursal => sucursal.id === nodoId)
    );
    return entidad?.id || this.aplanarArbolNegocio(this.arbolNegocioWizard).find(item => item.nivel === 'entidad')?.id || nodoId;
  }

  private avanzarASiguienteSucursal(): boolean {
    const nodos = this.nodosCapturablesParaFlujo();
    const actualId = this.arbolNegocioForm.controls.nodoSeleccionado.value || nodos[0]?.id || 'sucursal-1';
    const actualIndex = nodos.findIndex(nodo => nodo.id === actualId);
    const siguiente = nodos[actualIndex + 1];
    if (!siguiente) return false;

    this.seleccionarNodoArbol(siguiente);
    return true;
  }

  private retrocederANodoAnteriorArbol(): boolean {
    const nodos = this.nodosCapturablesParaFlujo();
    const actualId = this.arbolNegocioForm.controls.nodoSeleccionado.value || nodos[0]?.id || 'sucursal-1';
    const actualIndex = nodos.findIndex(nodo => nodo.id === actualId);
    const anterior = nodos[actualIndex - 1];
    if (!anterior) return false;

    this.arbolNegocioForm.patchValue({
      ubicacionSeleccionada: anterior.ruta,
      nivelSeleccionado: anterior.nivel,
      nodoSeleccionado: anterior.id,
    }, { emitEvent: false });
    this.cargarDatosSucursal(anterior.id);
    this.cargarAccesosNodo(anterior.id);
    this.cargarDocumentosNodo(anterior.id);
    this.aplicarComercioPorNodo(anterior);
    return true;
  }

  private actualizarNombreSucursalDesdeDatos(sucursalId: string, datosSucursal: Record<string, string | boolean>): void {
    const nodo = this.buscarNodoArbol(sucursalId);
    if (!nodo || nodo.nivel === 'caja') return;

    const municipio = `${datosSucursal['municipioComercial'] || ''}`.trim();
    const localidad = `${datosSucursal['localidadComercial'] || ''}`.trim();
    const colonia = `${datosSucursal['coloniaComercial'] || ''}`.trim();
    const nombreComercial = `${datosSucursal['nombreComercial'] || datosSucursal['razonSocial'] || ''}`.trim();
    if (!nombreComercial) return; // Preserve the displayed/default name until a commercial name is captured.
    let nombre = '';

    if (nombreComercial) {
      nombre = nombreComercial;
    } else if (nodo.nivel === 'sub-afiliado') {
      nombre = ['Sub Afiliado', municipio].filter(Boolean).join(' ');
    } else if (nodo.nivel === 'entidad') {
      nombre = ['Entidad', localidad].filter(Boolean).join(' ');
    } else if (nodo.nivel === 'sucursal') {
      const sufijo = this.municipioRepetidoEnSucursales(nodo.id, municipio) ? colonia : municipio;
      nombre = ['Sucursal', sufijo || municipio || colonia].filter(Boolean).join(' ');
    }

  if (!nombre) return;

const nombres = this.obtenerNombresArbol();
nombres[sucursalId] = nombre;

this.arbolNegocioForm.controls.nombresArbol.setValue(
  JSON.stringify(nombres),
  { emitEvent: false }
);

  }

  private municipioRepetidoEnSucursales(sucursalId: string, municipio: string): boolean {
    if (!municipio) return false;
    const datos = this.obtenerDatosPorSucursal();
    const parentId = sucursalId.includes('-sucursal-') ? sucursalId.replace(/-sucursal-\d+$/, '') : '';
    return this.aplanarArbolNegocio(this.arbolNegocioWizard).some(nodo => {
      if (nodo.id === sucursalId || nodo.nivel !== 'sucursal') return false;
      if (parentId && !nodo.id.startsWith(`${parentId}-sucursal-`)) return false;
      const datosNodo = datos[nodo.id];
      const municipioNodo = `${datosNodo?.['municipioComercial'] || ''}`.trim();
      return municipioNodo.toLowerCase() === municipio.toLowerCase();
    });
  }

  private formatearRutaNodoDesdeDatos(nodoId: string): string {
    const datosSucursal = this.obtenerDatosPorSucursal()[nodoId];
    const nombreComercial = `${datosSucursal?.['nombreComercial'] || datosSucursal?.['razonSocial'] || ''}`.trim();
    return nombreComercial;
  }

  private crearDatosGeneralesVacios(): Record<string, string | boolean> {
    return Object.fromEntries(
      Object.entries(this.datosForm.getRawValue()).map(([campo, valor]) => [campo, typeof valor === 'boolean' ? false : ''])
    );
  }

  private buscarTipoNegocioDesdeComercio(): TipoNegocio | undefined {
    const { nivel, tipoComercio } = this.comercioForm.getRawValue();
    return [
      {
        id: 'comercio-unico',
        titulo: 'Comercio único',
        descripcion: '',
        icono: '',
        imagen: 'assets/paquetes/comercio.png',
        iconoInferior: '',
        imagenInferior: 'assets/paquetes/usuario.png',
        nivel: 'Sucursal',
        tipoComercio: 'Sucursales Únicas',
        beneficios: [],
      },
      {
        id: 'sucursales-multiples',
        titulo: 'Sucursales múltiples',
        descripcion: '',
        icono: '',
        imagen: 'assets/paquetes/sucursales.png',
        iconoInferior: '',
        imagenInferior: 'assets/paquetes/grupo.png',
        nivel: 'Sucursal',
        tipoComercio: 'Sucursales de Grupo',
        beneficios: [],
      },
      {
        id: 'empresa-holding',
        titulo: 'Empresa holding',
        descripcion: '',
        icono: '',
        imagen: 'assets/paquetes/empresa.png',
        iconoInferior: '',
        imagenInferior: 'assets/paquetes/corona.png',
        nivel: 'Sub Afiliado',
        tipoComercio: 'Empresa Holding',
        beneficios: [],
      },
      {
        id: 'auditor-unico',
        titulo: 'Sucursales múltiples un solo auditor',
        descripcion: '',
        icono: '',
        imagen: 'assets/paquetes/auditor.png',
        iconoInferior: '',
        imagenInferior: 'assets/paquetes/seguridad.png',
        nivel: 'Entidad',
        tipoComercio: 'Empresa Grupo',
        beneficios: [],
      },
    ].find(tipo => tipo.nivel === nivel && tipo.tipoComercio === tipoComercio);
  }

  private copiarDomicilioFiscal(): void {
    const datos = this.datosForm.getRawValue();
    this.localidadesComercial = [...this.localidadesFiscal];
    this.cargandoLocalidadesComercial = false;

    this.datosForm.patchValue({

      codigoPostalComercial: datos.codigoPostal,
      tipoVialidadComercial: datos.tipoVialidad,
      nombreVialidadComercial: datos.nombreVialidad,
      numeroExteriorComercial: datos.numeroExterior,
      numeroInteriorComercial: datos.numeroInterior,
      coloniaComercial: datos.colonia,
      localidadComercial: datos.localidad,
      municipioComercial: datos.municipio,
      entidadFederativaComercial: datos.entidadFederativa,
      locationIDComercial: datos.locationID,
      entreCalleComercial: this.valorTexto(datos.entreCalle) ? datos.entreCalle : datos.entreCalleComercial,
      yCalleComercial: this.valorTexto(datos.yCalle) ? datos.yCalle : datos.yCalleComercial

    }, { emitEvent: false });

  }

  private limpiarDomicilioComercial(): void {
    this.localidadesComercial = [];
    this.cargandoLocalidadesComercial = false;

    this.datosForm.patchValue({
      codigoPostalComercial: '',
      tipoVialidadComercial: '',
      nombreVialidadComercial: '',
      numeroExteriorComercial: '',
      numeroInteriorComercial: '',
      coloniaComercial: '',
      localidadComercial: '',
      municipioComercial: '',
      entidadFederativaComercial: '',
      locationIDComercial: '',
      entreCalleComercial: '',
      yCalleComercial: '',
    }, { emitEvent: false });
  }


  // ── Validadores y lógica de accesos/liquidación (sin cambios) ─────────────────
  private camposCoincidenValidator(campo: string, confirmacion: string, errorKey: string): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.get(campo)?.value ?? ''}`.trim();
      const conf = `${control.get(confirmacion)?.value ?? ''}`.trim();
      if (!valor || !conf) return null;
      return valor === conf ? null : { [errorKey]: true };
    };
  }

  private rangoSplitReservaValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      if (control.get('modoReserva')?.value !== 'TRANSACCIONAL') return null;
      const split = Number(`${control.get('reservaSplit')?.value ?? ''}`.trim());
      return Number.isFinite(split) && split > 0 && split < 100 ? null : { rangoSplitInvalido: true };
    };
  }

  private clabeValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.value ?? ''}`.trim();
      if (!valor) return null;
      if (!/^\d{18}$/.test(valor)) return { clabeInvalida: true };
      const pesos = [3, 7, 1];
      const suma = valor
        .slice(0, 17)
        .split('')
        .reduce((total, digito, index) => total + (Number(digito) * pesos[index % 3]) % 10, 0);
      const verificador = (10 - (suma % 10)) % 10;
      return verificador === Number(valor[17]) ? null : { clabeInvalida: true };
    };
  }

  private numeroCuentaValidator(longitud: number, errorKey: string): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.value ?? ''}`.trim();
      if (!valor) return null;
      return new RegExp(`^\\d{${longitud}}$`).test(valor) ? null : { [errorKey]: true };
    };
  }

  private rfcValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.value ?? ''}`.trim().toUpperCase();
      if (!valor) return null;
      if (valor.length < 12 || valor.length > 13) return { rfcInvalido: true };
      return /^([A-ZÑ&]{3,4})\d{6}[A-Z0-9]{3}$/.test(valor) ? null : { rfcInvalido: true };
    };
  }

  private curpValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.value ?? ''}`.trim().toUpperCase();
      if (!valor) return null;
      if (valor.length !== 18) return { curpInvalida: true };
      const patron = /^[A-Z][AEIOUX][A-Z]{2}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[HM](AS|BC|BS|CC|CL|CM|CS|CH|DF|DG|GT|GR|HG|JC|MC|MN|MS|NT|NL|OC|PL|QT|QR|SP|SL|SR|TC|TS|TL|VZ|YN|ZS|NE)[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/;
      return patron.test(valor) ? null : { curpInvalida: true };
    };
  }

  private validadoresDatosPorCampo(nombre: string, requerido: boolean): ValidatorFn[] {
    const validadores: ValidatorFn[] = requerido ? [Validators.required] : [];
    const telefonoPattern = /^\d{10}$/;

    if (['rfc'].includes(nombre)) validadores.push(Validators.maxLength(13), this.rfcValidator());
    if (['curp'].includes(nombre)) validadores.push(Validators.minLength(18), Validators.maxLength(18), this.curpValidator());
    if (['correo', 'correoComercial', 'correoRepresentante'].includes(nombre)) validadores.push(Validators.email, this.emailValidator);
    if (['telefono', 'telefonoComercial', 'telefonoRepresentante', 'telefonoAdicionalComercial', 'telefonoAdicionalRepresentante'].includes(nombre)) {
      validadores.push(Validators.minLength(10), Validators.maxLength(10), Validators.pattern(telefonoPattern));
    }
    if (['codigoPostal', 'codigoPostalComercial', 'codigoPostalRepresentante'].includes(nombre)) {
      validadores.push(Validators.maxLength(10));
    }

    return validadores;
  }

 private actualizarValidadorCuentaLiquidacion(_tipoCuenta: string): void {
  const cuenta = this.liquidacionForm.controls.cuentaClabe;

  const valor = `${cuenta.value ?? ''}`.replace(/\D/g, '');

  if (valor !== cuenta.value) {
    cuenta.setValue(valor.slice(0, 18), { emitEvent: false });
  }

  cuenta.setValidators([
    Validators.required,
    this.numeroCuentaValidator(18, 'clabeInvalida')
  ]);

  cuenta.updateValueAndValidity({ emitEvent: false });
}

  private setValidators(control: AbstractControl, validators: ValidatorFn[] = []): void {
    control.setValidators(validators);
    control.updateValueAndValidity({ emitEvent: false });
  }

  private togglarControl(control: AbstractControl, visible: boolean, validators: ValidatorFn[] = []): void {
    if (visible) { control.enable({ emitEvent: false }); this.setValidators(control, validators); return; }
    control.clearValidators(); control.disable({ emitEvent: false }); control.updateValueAndValidity({ emitEvent: false });
  }

  private actualizarValidadoresAccesos(modoReserva: ModoReserva): void {
    this.modoReservaActual = modoReserva;
    this.togglarControl(this.accesosForm.controls.adminNombre, true, [Validators.required]);
    this.togglarControl(this.accesosForm.controls.adminPaterno, true, [Validators.required]);
    this.togglarControl(this.accesosForm.controls.adminMaterno, true, [Validators.required]);
    this.togglarControl(this.accesosForm.controls.adminCorreo, true, [Validators.required, Validators.email]);
    this.togglarControl(this.accesosForm.controls.adminConfirmarCorreo, true, [Validators.required, Validators.email]);
    this.togglarControl(this.accesosForm.controls.adminTelefono, true, [Validators.required, Validators.pattern(/^\d{10}$/)]);

    this.togglarControl(this.accesosForm.controls.perfilReservaNombre, false);
    this.togglarControl(this.accesosForm.controls.perfilReservaPaterno, false);
    this.togglarControl(this.accesosForm.controls.perfilReservaMaterno, false);
    this.togglarControl(this.accesosForm.controls.perfilReservaCorreo, false);
    this.togglarControl(this.accesosForm.controls.perfilReservaConfirmarCorreo, false);
    this.togglarControl(this.accesosForm.controls.perfilReservaTelefono, false);
    this.togglarControl(this.accesosForm.controls.reservaSplit, false);
    this.togglarControl(this.accesosForm.controls.pinAdministrador, false);
    this.togglarControl(this.accesosForm.controls.pinCorreo, false);
    this.togglarControl(this.accesosForm.controls.pinConfirmarCorreo, false);
    this.togglarControl(this.accesosForm.controls.pinContrasena, false);
    this.accesosForm.updateValueAndValidity({ emitEvent: false });
  }

  private actualizarEstadoLiquidacion(igualComercio: boolean): void {
    this.datosBeneficiarioIgualComercio = igualComercio;

    if (igualComercio) {
      this.sincronizarBeneficiarioDesdeComercio();
      this.controlesBeneficiario().forEach(control => control.disable({ emitEvent: false }));
    } else {
      this.controlesBeneficiario().forEach(control => control.enable({ emitEvent: false }));
      this.limpiarBeneficiario();
    }

    this.actualizarValidadoresBeneficiario(this.liquidacionForm.controls.tipoPersonaBeneficiario.value as TipoPersonaBeneficiario);
    this.liquidacionForm.updateValueAndValidity({ emitEvent: false });
  }

  private controlesBeneficiario(): AbstractControl[] {
    return [
      this.liquidacionForm.controls.tipoPersonaBeneficiario,
      this.liquidacionForm.controls.nombreBeneficiario,
      this.liquidacionForm.controls.apellidoPaternoBeneficiario,
      this.liquidacionForm.controls.apellidoMaternoBeneficiario,
      this.liquidacionForm.controls.correoBeneficiario,
      this.liquidacionForm.controls.direccionBeneficiario,
      this.liquidacionForm.controls.rfcBeneficiario,
      this.liquidacionForm.controls.actividadBeneficiario,
      this.liquidacionForm.controls.giroBeneficiario,
    ];
  }

  private limpiarBeneficiario(): void {
    this.tipoPersonaBeneficiario = 'fisica';
    this.liquidacionForm.patchValue({
      tipoPersonaBeneficiario: 'fisica',
      nombreBeneficiario: '',
      apellidoPaternoBeneficiario: '',
      apellidoMaternoBeneficiario: '',
      correoBeneficiario: '',
      direccionBeneficiario: '',
      rfcBeneficiario: '',
      actividadBeneficiario: '',
      giroBeneficiario: '',
    }, { emitEvent: false });
  }

  private actualizarValidadoresBeneficiario(tipo: TipoPersonaBeneficiario): void {
    const apellidosRequeridos = tipo === 'fisica' && !this.datosBeneficiarioIgualComercio;
    this.setValidators(this.liquidacionForm.controls.nombreBeneficiario, [Validators.required]);
    this.setValidators(this.liquidacionForm.controls.apellidoPaternoBeneficiario, apellidosRequeridos ? [Validators.required] : []);
    this.setValidators(this.liquidacionForm.controls.apellidoMaternoBeneficiario, apellidosRequeridos ? [Validators.required] : []);
    this.setValidators(this.liquidacionForm.controls.rfcBeneficiario, [Validators.required, Validators.maxLength(13), this.rfcValidator()]);
    if (tipo !== 'fisica' && !this.datosBeneficiarioIgualComercio) {
      this.liquidacionForm.patchValue({
        apellidoPaternoBeneficiario: '',
        apellidoMaternoBeneficiario: '',
      }, { emitEvent: false });
    }
  }

  private actualizarBancoDesdeClabe(clabe: string): void {
    const valor = `${clabe ?? ''}`.trim();
    if (!/^\d{18}$/.test(valor)) return;
    const banco = this.bancosPorClaveClabe[valor.slice(0, 3)];
    if (!banco) return;
    this.liquidacionForm.patchValue({ nombreBanco: banco }, { emitEvent: false });
  }

  private sincronizarBeneficiarioDesdeComercio(): void {
    const d = this.datosForm.getRawValue();
    const tipo = this.tipoPersonaBeneficiarioDesdeRol();
    this.tipoPersonaBeneficiario = tipo;
    const direccion = d.direccionComercial || [
      d.tipoVialidadComercial,
      d.nombreVialidadComercial,
      d.numeroExteriorComercial,
      d.numeroInteriorComercial,
      d.coloniaComercial,
      d.localidadComercial,
      d.municipioComercial,
      d.entidadFederativaComercial,
    ].filter(Boolean).join(', ') || [d.ciudad, d.departamento].filter(Boolean).join(', ');
    this.liquidacionForm.patchValue({
      tipoPersonaBeneficiario: tipo,
      nombreBeneficiario: tipo === 'fisica' ? d.nombre || '' : d.razonSocial || d.nombreComercial || '',
      apellidoPaternoBeneficiario: tipo === 'fisica' ? d.apellidoPaterno || '' : '',
      apellidoMaternoBeneficiario: tipo === 'fisica' ? d.apellidoMaterno || '' : '',
      correoBeneficiario: d.correoComercial || d.correo || '',
      direccionBeneficiario: direccion,
      rfcBeneficiario: d.rfc || '',
      actividadBeneficiario: d.actividad || d.descripcionGiro || '',
      giroBeneficiario: d.giroComercial || d.descripcionGiro || '',
    }, { emitEvent: false });
    this.actualizarValidadoresBeneficiario(tipo);
  }

  private tipoPersonaBeneficiarioDesdeRol(): TipoPersonaBeneficiario {
    const { nivel, tipoComercio } = this.comercioForm.getRawValue();
    const rol = ['Referenciador', 'Comisionista'].includes(nivel) ? nivel : tipoComercio;
    const rolesPersonaFisica = ['Persona Física', 'Sucursal Persona Física', 'Referenciador', 'Comisionista'];
    return rolesPersonaFisica.includes(rol) ? 'fisica' : 'moral';
  }
}
