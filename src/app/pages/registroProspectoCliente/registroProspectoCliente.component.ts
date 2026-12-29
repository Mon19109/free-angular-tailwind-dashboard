import { LocalidadesService, CodigoPostalLocalizacion } from '../../services/localidades.service';
import { RegimenFiscalService } from '../../services/regimen-fiscal.service';
import { DOCUMENTOS_ADICIONALES, FORMATOS_CATALOGO_COSTOS, documentoAdicional, archivoAdicionalValido } from '../../shared/utils/documentos-adicionales';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Meta } from '@angular/platform-browser';
import { CommonModule } from '@angular/common';
import { ProcessingOverlayComponent } from '../../shared/components/processing-overlay/processing-overlay.component';
import { Component, DestroyRef, EventEmitter, HostListener, Input, OnChanges, OnInit, Output, SimpleChanges, inject } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterModule } from '@angular/router';
//import { concatMap, finalize, from, map, Observable, of, Subject, takeUntil, switchMap, tap, throwError, toArray } from 'rxjs';
import {
  catchError,
  defer,
  firstValueFrom,
  concatMap,
  debounceTime,
  distinctUntilChanged,
  finalize,
  from,
  map,
  Observable,
  of,
  Subject,
  startWith,
  switchMap,
  takeUntil,
  tap,
  throwError,
  toArray
} from 'rxjs';
import { StepAccesosComponent, UsuarioAccesoConfig, correosAccesoDuplicadosValidator } from '../preRegistro/components/accesos/step-accesos.component';
import { StepComercioComponent } from '../preRegistro/components/comercio/step-comercio.component';
import { StepDatosComponent } from '../preRegistro/components/datos-generales/step-datos.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';
import { StepLiquidacionComponent } from '../preRegistro/components/liquidacion/step-liquidacion.component';
import { DocumentoRequerido } from '../preRegistro/models/preregistro.models';
import { ThemeToggleButtonComponent } from '../../shared/components/common/theme-toggle/theme-toggle-button.component';
import { ProspectoCliente, ProspectoClienteService } from '../../services/prospecto-cliente.service';
import { CuentaComercioService } from '../../services/cuenta-comercio.service';
import { ArbolNodoApi, ArbolNodosService } from '../../services/arbol-nodos.service';
import { DocumentoProspectoApi, DocumentosProspectoService } from '../../services/documentos-prospecto.service';
import { ActividadesService } from '../../services/actividades.service';

import { ActualizarDatosComercioService } from '../../services/actualizar-datos-comercio.service';
import { RegistroLiquidacionPayload, RegistroLiquidacionService } from '../../services/registro-liquidacion.service';

import { PreRegistroService } from '../../services/preregistro.service';
import { PreregistroDocumentosService } from '../../services/preregistro-documentos.service';
import { RegistroAccesoPayload, RegistroAccesosService } from '../../services/registro-accesos.service';
import { SeguimientoProspectoService } from '../../services/seguimiento-prospecto.service';
import { SeguimientoNavigationService } from '../../services/seguimiento-navigation.service';

type ModoReserva = 'NINGUNO' | 'MANUAL' | 'TRANSACCIONAL' | 'AUTOMÁTICO' | 'COMPLETO';
type TipoPersonaBeneficiario = 'fisica' | 'moral';
type PrefijoAcceso = 'admin' | 'fac' | 'tkt' | 'controlador' | 'supervisor';

interface NodoProspecto {
  id: string;
  nombre: string;
  nivel: 'sub-afiliado' | 'entidad' | 'sucursal' | 'caja' | string;
  idSirio?: string;
  nodeID?: string;
  levelType?: number;
  status?: number;
  commerceGuid?: string;
  hijos?: NodoProspecto[];
}

@Component({
  selector: 'app-registro-prospecto-cliente',
  host: { '[class.internal-registration-host]': 'modoInterno' },
  standalone: true,
  imports: [
    ProcessingOverlayComponent,
    CommonModule,
    FormsModule,
    ReactiveFormsModule,
    RouterModule,
    StepComercioComponent,
    StepDatosComponent,
    StepAccesosComponent,
    StepDocumentosComponent,
    StepLiquidacionComponent,
    ThemeToggleButtonComponent
  ],
  templateUrl: './registroProspectoCliente.component.html',
  styleUrls: ['../login/login.component.css', '../registroCliente/registroCliente.component.css', './registroProspectoCliente.component.css', '../../shared/components/processing-overlay/preregistro-popups.css']
})
export class RegistroProspectoClienteComponent implements OnInit, OnChanges {
  private readonly sessionAuth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  arbolMinimizado = false;
  @Input() modoInterno = false;
  @Input() soloLiquidacion = false;
  @Output() liquidacionGuardada = new EventEmitter<string>();
  @Input() seccionInterna: 'liquidacion' | 'accesos' | null = null;
  @Output() seccionInternaChange = new EventEmitter<'liquidacion' | 'accesos' | null>();
  @Input() arbolInterno: NodoProspecto[] = [];
  @Input() nodoInterno = '';
  @Output() nodoInternoChange = new EventEmitter<string>();

  ngOnChanges(changes?: SimpleChanges): void {
    if (changes && !changes['modoInterno'] && !changes['arbolInterno'] && !changes['nodoInterno']) return;
    if (!this.modoInterno) return;
    this.cargando = false;
    this.arbolRealCargado = true;
    this.arbol = this.arbolInterno;
    if (this.nodoInterno) this.seleccionarNodo(this.nodoInterno);
  }

  get prospectoBearerToken(): string { return this.modoInterno ? this.sessionAuth.getToken() || '' : ''; }
  private readonly fb = inject(FormBuilder);
  private readonly registroAccesosService = inject(RegistroAccesosService);
  private readonly seguimientoProspectoService = inject(SeguimientoProspectoService);
  readonly estadosCorreos: Record<
  string,
  'pendiente' | 'verificando' | 'disponible' | 'registrado' | 'error'
> = {};

private iniciarValidacionCorreos(): void {
  const prefijos: PrefijoAcceso[] = [
    'admin',
    'fac',
    'tkt',
    'controlador',
    'supervisor'
  ];

  for (const prefijo of prefijos) {
    const control = this.accesosForm.get(`${prefijo}Correo`);

    if (!control) continue;

    control.valueChanges.pipe(
      startWith(control.value),
      tap(() => {
        this.estadosCorreos[prefijo] = 'pendiente';
        delete this.correosVerificados[prefijo];
      }),
      debounceTime(600),
      distinctUntilChanged(),
      switchMap(valor => {
        if (this.modoInterno) return of(null);

        const email = String(valor ?? '').trim();
        const nodeRef = this.nodoSeleccionado;

        if (
          !nodeRef ||
          !email ||
          control.invalid ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
          return of(null);
        }

        this.estadosCorreos[prefijo] = 'verificando';

        return this.seguimientoProspectoService
          .verificarCorreo(nodeRef, email)
          .pipe(
            map(resultado => ({
              nodeRef,
              email,
              available: resultado.available
            })),
            catchError(() => {
              this.estadosCorreos[prefijo] = 'error';
              return of(null);
            })
          );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(resultado => {
      if (!resultado) return;

      if (
        this.modoInterno ||
        this.nodoSeleccionado !== resultado.nodeRef ||
        String(control.value ?? '').trim() !== resultado.email
      ) {
        return;
      }

      this.estadosCorreos[prefijo] = resultado.available
        ? 'disponible'
        : 'registrado';

      if (resultado.available) {
        this.correosVerificados[prefijo] = {
          nodeRef: resultado.nodeRef,
          email: resultado.email
        };
      }
    });
  }
}

correosAccesosDisponibles(): boolean {
  if (this.modoInterno) return true;

  return this.usuariosAcceso.every(usuario => {
    const prefijo = usuario.prefijo;
    const email = String(
      this.accesosForm.get(`${prefijo}Correo`)?.value ?? ''
    ).trim();

    const verificado = this.correosVerificados[prefijo];

    return (
      this.estadosCorreos[prefijo] === 'disponible' &&
      verificado?.nodeRef === this.nodoSeleccionado &&
      verificado?.email === email
    );
  });
}






private readonly correosVerificados: Record<string, {
  nodeRef: string;
  email: string;
}> = {};
  private readonly seguimientoNavigation = inject(SeguimientoNavigationService);
  private seguimientoVersion = 0;
  private consultaArbolVersion = 0;
  private readonly accesosCompletadosPorNodo = new Set<string>();
  private readonly preregistroDocumentosService = inject(PreregistroDocumentosService);
  private readonly actualizarDatosComercioService = inject(ActualizarDatosComercioService);
  private readonly registroLiquidacionService = inject(RegistroLiquidacionService);
  private readonly preRegistroService = inject(PreRegistroService);
  private readonly actividadesService = inject(ActividadesService);
  private readonly route = inject(ActivatedRoute);
  private readonly prospectoService = inject(ProspectoClienteService);
  private readonly cuentaComercioService = inject(CuentaComercioService);
  private readonly arbolNodosService = inject(ArbolNodosService);
  private readonly documentosService = inject(DocumentosProspectoService);

  readonly tiposCuenta = ['CLABE', 'Tarjeta'];
  private readonly usuariosBase: UsuarioAccesoConfig[] = [
    {
      prefijo: 'admin',
      titulo: 'Administrador de la Plataforma',
      descripcion: 'con Acceso Total y Gestión de Pagos.',
      icono: 'fa-regular fa-user'
    }
  ];
  private readonly usuariosFacTkt: UsuarioAccesoConfig[] = [
    {
      prefijo: 'fac',
      titulo: 'Usuario Administrador FAC',
      descripcion: 'con acceso para administración FAC.',
      icono: 'fa-regular fa-user'
    },
    {
      prefijo: 'tkt',
      titulo: 'Usuario Administrador TKT',
      descripcion: 'con acceso para administración TKT.',
      icono: 'fa-regular fa-user'
    }
  ];
  private readonly usuariosAgrupadora: UsuarioAccesoConfig[] = [
    {
      prefijo: 'controlador',
      titulo: 'Usuario Controlador de Recursos',
      descripcion: 'para controlar los recursos del comercio.',
      icono: 'fa-solid fa-user-shield'
    },
    {
      prefijo: 'supervisor',
      titulo: 'Usuario Supervisor de Terminales',
      descripcion: 'para supervisar las terminales del comercio.',
      icono: 'fa-solid fa-user-check'
    }
  ];

  readonly accesosForm = this.fb.nonNullable.group({
    modoReserva: ['NINGUNO' as ModoReserva, Validators.required],
    reservaSplit: [''],
    adminNombre: ['', Validators.required],
    adminPaterno: ['', Validators.required],
    adminMaterno: ['', Validators.required],
    adminCorreo: ['', [Validators.required, Validators.email]],
    adminConfirmarCorreo: ['', [Validators.required, Validators.email]],
    adminTelefono: ['', [Validators.required, Validators.pattern(/^\d{10}$/)]],
    facNombre: [''], facPaterno: [''], facMaterno: [''], facCorreo: ['', Validators.email], facConfirmarCorreo: ['', Validators.email], facTelefono: [''],
    tktNombre: [''], tktPaterno: [''], tktMaterno: [''], tktCorreo: ['', Validators.email], tktConfirmarCorreo: ['', Validators.email], tktTelefono: [''],
    controladorNombre: [''], controladorPaterno: [''], controladorMaterno: [''], controladorCorreo: ['', Validators.email], controladorConfirmarCorreo: ['', Validators.email], controladorTelefono: [''],
    supervisorNombre: [''], supervisorPaterno: [''], supervisorMaterno: [''], supervisorCorreo: ['', Validators.email], supervisorConfirmarCorreo: ['', Validators.email], supervisorTelefono: [''],
    perfilReservaNombre: [''], perfilReservaPaterno: [''], perfilReservaMaterno: [''], perfilReservaCorreo: [''], perfilReservaConfirmarCorreo: [''], perfilReservaTelefono: [''],
    cajasTPV: ['1', [Validators.required, Validators.pattern(/^[1-9]\d*$/)]],
    tieneSupervisor: ['si', Validators.required],
    pinAdministrador: [''], pinCorreo: [''], pinConfirmarCorreo: [''], pinContrasena: ['']
  }, {
    validators: [
      this.camposCoincidenValidator('adminCorreo', 'adminConfirmarCorreo', 'adminCorreosDistintos'),
      this.camposCoincidenValidator('facCorreo', 'facConfirmarCorreo', 'facCorreosDistintos'),
      this.camposCoincidenValidator('tktCorreo', 'tktConfirmarCorreo', 'tktCorreosDistintos'),
      this.camposCoincidenValidator('controladorCorreo', 'controladorConfirmarCorreo', 'controladorCorreosDistintos'),
      this.camposCoincidenValidator('supervisorCorreo', 'supervisorConfirmarCorreo', 'supervisorCorreosDistintos'),
      this.camposCoincidenValidator('perfilReservaCorreo', 'perfilReservaConfirmarCorreo', 'perfilCorreosDistintos'),
      this.camposCoincidenValidator('pinCorreo', 'pinConfirmarCorreo', 'pinCorreosDistintos')
    ]
  });

  readonly liquidacionForm = this.fb.nonNullable.group({
    cuentaFueraRed: ['otros-bancos', Validators.required],
    digitoVerificador: [''],
    tipoPersonaBeneficiario: ['fisica' as TipoPersonaBeneficiario, Validators.required],
    beneficiarioIgualComercio: [false],
    nombreBeneficiario: ['', Validators.required],
    apellidoPaternoBeneficiario: ['', Validators.required],
    apellidoMaternoBeneficiario: ['', Validators.required],
    correoBeneficiario: ['', [Validators.required, Validators.email]],
    direccionBeneficiario: ['', Validators.required],
    rfcBeneficiario: ['', [Validators.required, this.rfcValidator()]],
    actividadBeneficiario: ['', Validators.required],
    giroBeneficiario: ['', Validators.required],
    idActivity: this.fb.control<number | null>(null),
    giro: this.fb.control<number | null>(null),
    tipoCuenta: ['CLABE', Validators.required],
    cuentaClabe: ['', Validators.required],
    idInstitution: this.fb.control<number | null>(null),
    accountNumber: this.fb.control<string | null>(null),
    nombreBanco: ['', Validators.required],
    direccionBanco: ['', Validators.required],
    telefonoBanco: ['', [Validators.required, Validators.pattern(/^\d{10}$/)]],
    requiereReferenciaInstitucion: [false],
    institutionReference: [''],
    aditionalPhone: [''],
    aditionalEmail: [''],
    aditionalEmail2: [''],
    aditionalEmail3: [''],
    emailBanco: ['', [Validators.required, Validators.email]]
  });

  prospectId = '';
  link = '';
  private enlaceVinculado = false;
  cargando = true;
  guardando = false;
  error = '';
  pasoActivo: 'liquidacion' | 'accesos' = 'liquidacion';
  prospecto: ProspectoCliente | null = null;
  cuentaComercio: Record<string, unknown> | null = null;
  arbol: NodoProspecto[] = [];
  nodoSeleccionado = '';
  usuarioActivo = 'admin';
  cargandoCuenta = false;
  private permisosPublicosNodo = '';
  private liquidacionPermitidaPublica = false;
  private accesosPermitidosPublicos = false;
  estatusPublico: number | null = null;
  get seccionesInformativasBloqueadasPorEstatus(): boolean {
  return !this.modoInterno &&
    this.estatusPublico !== null &&
    [31, 33, 34, 36].includes(this.estatusPublico);
}
  tiposLiquidacionPermitidos: string[] = [];


  private reanudarEtapasPublicas = false;
  liquidacionCapturaExenta = false;
  liquidacionAutomaticaRequerida = false;
  private configuracionesAgrupadoraIntentadas = new Set<string>();
configurandoLiquidacionAgrupadora = false;
errorLiquidacionAgrupadora = '';
  get mostrarAccesosPublicos(): boolean {
    return this.modoInterno || this.estatusPublico === 36;
  }

  get liquidacionPublicaBloqueada(): boolean {
    return !this.modoInterno && (!this.liquidacionConsultada || this.permisosPublicosNodo !== this.nodoSeleccionado
      || !this.liquidacionPermitidaPublica || this.pasosFinalesBloqueadosPorEstatus);
  }

  get mostrarLiquidacionPublica(): boolean {
    return this.modoInterno || (
      this.enlaceAutorizado &&
      this.liquidacionConsultada &&
      this.permisosPublicosNodo === this.nodoSeleccionado &&
      !this.liquidacionPublicaBloqueada && !this.liquidacionCapturaExenta
    );
  }

  get accesosPublicosBloqueados(): boolean {
    return !this.modoInterno && (!this.liquidacionConsultada || this.permisosPublicosNodo !== this.nodoSeleccionado
      || !this.mostrarAccesosPublicos || !this.accesosPermitidosPublicos || this.pasosFinalesBloqueadosPorEstatus);
  }
  liquidacionConsultada = false;
  liquidacionExistente = false;
  errorLiquidacion = '';
  guardandoLiquidacion = false;
  liquidacionRegistrada = false;
  modalLiquidacion: 'en-red' | 'guardada' | null = null;
  private avisoValidacionBancariaCerrado = false;

get mostrarAvisoValidacionBancaria(): boolean {
  return !this.modoInterno
    && this.liquidacionConsultada
    && this.estatusPublico === 33
    && !this.avisoValidacionBancariaCerrado
    && !this.modalLiquidacion;
}

cerrarAvisoValidacionBancaria(): void {
  this.avisoValidacionBancariaCerrado = true;
  this.cerrarPagina();
}
  private readonly liquidacionPorNodo: Record<string, ReturnType<RegistroProspectoClienteComponent['estadoLiquidacionActual']>> = {};
  private arbolRealCargado = false;
  private consultaCuentaVersion = 0;
  private opcionLiquidacionAnterior = 'otros-bancos';
  modalAccesos: string | null = null;
  errorProspecto = '';
  intentoGuardarLiquidacion = false;
  erroresArchivos: Record<'carta' | 'edc', string> = { carta: '', edc: '' };
  errorCatalogoLiquidacion = '';
  private consultaCatalogoVersion = 0;
  cargandoArbol = false;
  errorArbol = '';
  registroFinalizado = false;
  private readonly meta = inject(Meta);
  enlaceAutorizado = false;
  readonly mostrarSoloPasosFinales = true;
  seccionInformativaAbierta: 'comercio' | 'datos' | 'documentos' | null = 'comercio';
  cargandoDocumentos = false;
  errorDocumentos = '';
  private consultaDocumentosVersion = 0;
  private consultaInformacionVersion = 0;
  private readonly nodeReadsCancelled = new Subject<void>();
  private nodoRaizPublico = '';
  documentosProspecto: DocumentoProspectoApi[] = [];
  archivosInvalidos = false;
  cartaLiquidacionArchivoNombre = '';
  caratulaEdcArchivoNombre = '';
  private documentosLiquidacionSubidos = false;
  validandoArchivos = 0;
  private perfilesEnviadosPorNodo: Record<string, number[]> = {};
  private cartaLiquidacionArchivo: File | null = null;
  private caratulaEdcArchivo: File | null = null;
  readonly comercioForm = this.fb.nonNullable.group({
    nivel: ['', Validators.required],
    tipoComercio: ['', Validators.required],
    afiliacionComisionista: ['']
  });
  private readonly localidadesDatosService = inject(LocalidadesService);
  localidadesDatos: Record<string,CodigoPostalLocalizacion[]> = {DF:[],DC:[],REP:[]};
  buscarLocalidadesDatos(tipo: 'DF'|'DC'|'REP'): void {
    if (!this.puedeActualizarDatosGenerales) return;
    const key = tipo === 'DF' ? 'codigoPostal' : tipo === 'DC' ? 'codigoPostalComercial' : 'codigoPostalRepresentante';
    const codigo = this.datosForm.get(key)!.value;
    const node = this.nodoSeleccionado;
    if (!/^\d{5}$/.test(codigo)) return;
    this.localidadesDatosService.obtenerPorCodigoPostal(codigo,true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rows => { if (node === this.nodoSeleccionado && codigo === this.datosForm.get(key)!.value) this.localidadesDatos[tipo] = rows; },
      error: () => { if (node === this.nodoSeleccionado) this.mensajeDatosGenerales = 'No fue posible consultar las colonias. Conserva tus datos y reintenta.'; }
    });
  }
  seleccionarLocalidadDatos(id: string, tipo: 'DF'|'DC'|'REP'): void {
    const row = id ? this.localidadesDatos[tipo].find(item => String(item.idLocalidad) === id) : undefined;
    if (!row || !this.puedeActualizarDatosGenerales) return;
    const sufijo = tipo === 'DF' ? '' : tipo === 'DC' ? 'Comercial' : 'Representante';
    this.datosForm.patchValue({['colonia'+sufijo]:row.colonia ?? '', ['municipio'+sufijo]:row.municipio ?? '',
      ...(tipo === 'REP' ? {} : {['localidad'+sufijo]:row.colonia ?? ''}),
      [tipo === 'REP' ? 'estadoRepresentante' : 'entidadFederativa'+sufijo]:row.estado ?? row.federativeEntity ?? '', ['locationID'+sufijo]:id});
  }
  private readonly regimenDatosService = inject(RegimenFiscalService);
  guardandoDatosGenerales = false;
  mensajeDatosGenerales = '';
  modalDatosGenerales = false;
  private catalogoRegimenDatos: Array<{codigo:string; descripcion:string}> = [];
  get opcionesRegimenDatos(): Array<{value:string;label:string}> {
    const options = this.catalogoRegimenDatos.map(row=>({value:row.codigo,label:row.descripcion}));
    const actual = this.datosForm.controls.regimenFiscal.value;
    const descripcion = String(this.cuentaComercio?.['fiscalRegime'] ?? '') === actual
      ? this.texto(this.cuentaComercio?.['fiscalRegimeDescription']) : '';
    return actual && !options.some(row=>row.value===actual) ? [{value:actual,label:descripcion || actual},...options] : options;
  }
  cerrarModalDatosGenerales(): void { this.modalDatosGenerales = false; }
  private datosGeneralesOriginales: Record<string, unknown> = {};
  private regimenesDatosCargados = false;
  get camposEditablesDatos(): string[] {
    const fields = this.cuentaComercio?.['generalInformationEditFields'];
    return !this.modoInterno && this.enlaceAutorizado && !this.registroFinalizado && Array.isArray(fields)
      ? fields.filter((key): key is string => typeof key === 'string' && Object.hasOwn(this.datosForm.controls,key)) : [];
  }
 get datosGeneralesBloqueadosPorEstatus(): boolean {
  const status = this.buscarNodo(this.arbol, this.nodoSeleccionado)?.status;

  return !this.modoInterno &&
    (status === 31 || status === 19);
}

get puedeActualizarDatosGenerales(): boolean {
  return !!this.nodoSeleccionado &&
    !this.datosGeneralesBloqueadosPorEstatus &&
    this.camposEditablesDatos.length > 0 &&
    !this.errorProspecto;
}
  private configurarValidadoresDatosGenerales(): void {
    if (!this.puedeActualizarDatosGenerales) return;
      const opcionales = ['numeroInterior','entreCalle','yCalle','numeroInteriorComercial','entreCalleComercial','yCalleComercial',
        'correoComercial','telefonoComercial','telefonoAdicionalComercial','telefonoAdicionalRepresentante',
        'correoRepresentante','telefonoRepresentante','numeroInteriorRepresentante'];
      for (const key of this.camposEditablesDatos) {
        const control = this.datosForm.get(key)!;
        const validators: ValidatorFn[] = !this.campoDatoActivo(key) || opcionales.includes(key) || key.endsWith('Id') || key.startsWith('locationID') ? [] : [Validators.required];
        if (key.startsWith('correo')) validators.push(Validators.email,Validators.pattern(/^[^\s@]+@[^\s@]+\.[^\s@]+$/));
        if (key.startsWith('telefono')) validators.push(Validators.pattern(/^\d{10}$/));
        if (key === 'rfc') validators.push(this.rfcValidator(),Validators.maxLength(13));
        if (key === 'curp') validators.push(Validators.minLength(18),Validators.maxLength(18), Validators.pattern(/^[A-Z][AEIOUX][A-Z]{2}\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])[HM](AS|BC|BS|CC|CL|CM|CS|CH|DF|DG|GT|GR|HG|JC|MC|MN|MS|NT|NL|OC|PL|QT|QR|SP|SL|SR|TC|TS|TL|VZ|YN|ZS|NE)[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/i));
        control.setValidators(validators); control.enable({emitEvent:false}); control.updateValueAndValidity({emitEvent:false});
      }
  }

  private campoDatoActivo(campo: string): boolean {
    const pf = this.datosForm.controls.tipoPersona.value === 'PF';
    if (['nombre','apellidoPaterno','apellidoMaterno','curp','actividad','actividadId'].includes(campo)) return pf;
    if (['razonSocial','giroComercial','giroId','descripcionGiro','mcc'].includes(campo) || campo.endsWith('Representante')) return !pf;
    return true;
  }

  actualizarDatosGenerales(): void {
    if (!this.puedeActualizarDatosGenerales || this.guardandoDatosGenerales) return;
    const node = this.nodoSeleccionado;
    const baseline = {...this.datosGeneralesOriginales};
    const values = this.datosForm.getRawValue() as Record<string,unknown>;
    const cambios = Object.fromEntries(this.camposEditablesDatos.filter(key => this.campoDatoActivo(key) && values[key] !== this.datosGeneralesOriginales[key]).map(key => [key,values[key]]));
    if (!Object.keys(cambios).length) { this.mensajeDatosGenerales = 'No hay cambios para actualizar.'; return; }
    this.configurarValidadoresDatosGenerales();
    const revisar = Object.hasOwn(cambios,'tipoPersona') ? this.camposEditablesDatos.filter(key=>this.campoDatoActivo(key)) : Object.keys(cambios);
    const invalidos = revisar.filter(key => this.datosForm.get(key)?.invalid);
    if (invalidos.length) {
      invalidos.forEach(key => this.datosForm.get(key)?.markAsTouched());
      this.mensajeDatosGenerales = 'Revisa los campos modificados antes de actualizar.'; return;
    }
    if (Object.hasOwn(cambios,'regimenFiscal') && !this.catalogoRegimenDatos.some(row=>row.codigo===cambios['regimenFiscal'])) {
      this.mensajeDatosGenerales = 'Selecciona el régimen fiscal desde el catálogo.'; return;
    }
    const esperado = {...cambios};
    this.guardandoDatosGenerales = true; this.modalDatosGenerales = false; this.mensajeDatosGenerales = '';
    this.seguimientoProspectoService.actualizarDatosGenerales(node,cambios).pipe(
      switchMap(result => {
        if (result.success !== true) return throwError(() => new Error('No confirmado'));
        for (const key of ['actividadId','giroId','regimenFiscal']) {
          if (Object.hasOwn(esperado,key) && typeof result.catalogValues?.[key] === 'string') esperado[key] = result.catalogValues[key];
        }
        return this.seguimientoProspectoService.consultarCuenta(node);
      }),
      takeUntilDestroyed(this.destroyRef), finalize(() => { this.guardandoDatosGenerales = false; })
    ).subscribe({
      next: result => {
        if (this.nodoSeleccionado !== node || !this.enlaceAutorizado) return;
        if ((result as {success?: boolean})?.success !== true) { this.mensajeDatosGenerales = 'No fue posible confirmar los datos guardados. Se conserva tu captura.'; return; }
        const original = this.cuentaComercio;
        this.cuentaComercio = this.extraerCuenta(result);
        this.cargarFormulariosDesdeGet();
        const leidos = this.datosForm.getRawValue() as Record<string,unknown>;
        const confirmado = Object.keys(esperado).filter(key => !key.startsWith('locationID')).every(key => String(leidos[key] ?? '') === String(esperado[key] ?? ''));
        if (!confirmado) {
          this.cuentaComercio = original; this.datosGeneralesOriginales = baseline; this.datosForm.patchValue(values, {emitEvent:false});
          this.mensajeDatosGenerales = 'No fue posible confirmar todos los cambios. Se conserva tu captura para revisión.';
        } else { this.mensajeDatosGenerales = ''; this.modalDatosGenerales = true; }
      },
      error: error => {
        if (this.nodoSeleccionado !== node) return;
        this.manejarErrorAutorizacionPublica(error);
        this.mensajeDatosGenerales = 'No fue posible actualizar o confirmar los datos. Se conserva tu captura; puedes reintentar.';
      }
    });
  }

  readonly datosForm = this.fb.nonNullable.group({
    razonSocial: [''], nombreComercial: [''], rfc: [''], regimenFiscal: [''], giroComercial: [''], descripcionGiro: [''], mcc: [''],
    mismaInfoFiscalEntidad: [false], nombre: [''], apellidoPaterno: [''], apellidoMaterno: [''], curp: [''], actividad: [''], actividadId: [''], giroId: [''], tipoPersona: [''],
    correo: ['', Validators.email], telefono: [''], departamento: [''], ciudad: [''], direccionComercial: [''], codigoPostal: [''], tipoVialidad: [''],
    nombreVialidad: [''], numeroExterior: [''], numeroInterior: [''], colonia: [''], localidad: [''], municipio: [''], entidadFederativa: [''],
    locationID: [''], entreCalle: [''], yCalle: [''], nombreRepresentante: [''], apellidoPaternoRepresentante: [''], apellidoMaternoRepresentante: [''],
    calleRepresentante: [''], numeroExteriorRepresentante: [''], numeroInteriorRepresentante: [''], codigoPostalRepresentante: [''], coloniaRepresentante: [''],
    municipioRepresentante: [''], estadoRepresentante: [''], locationIDRepresentante: [''], correoRepresentante: [''], telefonoRepresentante: [''],
    telefonoAdicionalRepresentante: [''], mismoDomicilio: [false], codigoPostalComercial: [''], tipoVialidadComercial: [''], nombreVialidadComercial: [''],
    numeroExteriorComercial: [''], numeroInteriorComercial: [''], coloniaComercial: [''], localidadComercial: [''], municipioComercial: [''],
    entidadFederativaComercial: [''], locationIDComercial: [''], entreCalleComercial: [''], yCalleComercial: [''], correoComercial: [''],
    telefonoComercial: [''], telefonoAdicionalComercial: ['']
  });
  readonly niveles = ['Sub Afiliado', 'Entidad', 'Sucursal', 'Caja'];
  readonly tiposComercio = ['Empresa Grupo', 'Sucursales de Grupo', 'Persona Física'];
  readonly tiposPersona = ['Jurídica', 'Natural'];
  regimenesFiscales: string[] = [];
  readonly girosComerciales: string[] = [];
  readonly departamentos: string[] = [];
  readonly ciudades: string[] = [];
  readonly documentos: DocumentoRequerido[] = [];
  private accesosPorNodo: Record<string, ReturnType<typeof this.accesosForm.getRawValue>> = {};

  ngOnInit(): void {
    this.iniciarValidacionCorreos();
    if (!this.modoInterno) {
      const previous = this.meta.getTag('name="referrer"')?.content;
      this.meta.updateTag({ name: 'referrer', content: 'no-referrer' });
      this.destroyRef.onDestroy(() => previous === undefined
        ? this.meta.removeTag('name="referrer"')
        : this.meta.updateTag({ name: 'referrer', content: previous }));
      const params = this.route.snapshot.queryParamMap;
      const pathLink = this.route.snapshot.paramMap.get('link') || '';
      this.prospectId = params.get('prospectId')
  || params.get('prospect')
  || params.get('id')
  || '';

this.link = params.get('link') || pathLink;
    }

    this.datosForm.controls.tipoPersona.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.configurarValidadoresDatosGenerales());

    this.liquidacionForm.controls.cuentaFueraRed.valueChanges
      .subscribe(valor => this.cambiarOpcionLiquidacion(valor));
    this.liquidacionForm.controls.tipoPersonaBeneficiario.valueChanges
      .subscribe(tipo => this.actualizarValidadoresBeneficiario(tipo as TipoPersonaBeneficiario));
    this.liquidacionForm.controls.beneficiarioIgualComercio.valueChanges
      .subscribe(valor => {
        if (valor) this.sincronizarBeneficiarioDesdeComercio();
        else this.limpiarDatosBeneficiario();
      });
    this.liquidacionForm.controls.tipoCuenta.valueChanges
      .subscribe(() => this.actualizarValidadorCuentaLiquidacion());

    for (const [key,tipo] of [['codigoPostal','DF'],['codigoPostalComercial','DC'],['codigoPostalRepresentante','REP']] as const) {
      this.datosForm.controls[key].valueChanges.pipe(debounceTime(350),distinctUntilChanged(),takeUntilDestroyed(this.destroyRef))
        .subscribe(() => this.buscarLocalidadesDatos(tipo));
    }
    this.actualizarEstadoLiquidacion();
    this.actualizarValidadorCuentaLiquidacion();
    this.actualizarValidadoresAccesos();

    if (this.modoInterno) return;

    this.cargarProspecto();
  }

  @HostListener('window:pageshow', ['$event'])
  restaurarNavegacionPublica(event: PageTransitionEvent): void {
    if (this.modoInterno || !event.persisted) return;
    this.nodeReadsCancelled.next();
    const version = ++this.seguimientoVersion;
    this.enlaceVinculado = false;
    this.consultaCuentaVersion++;
    this.consultaCatalogoVersion++;
    this.consultaDocumentosVersion++;
    this.consultaArbolVersion++;
    this.enlaceAutorizado = false;
    this.registroFinalizado = false;
    this.error = '';
    this.errorProspecto = '';
    this.errorArbol = '';
    this.errorDocumentos = '';
    this.errorLiquidacion = '';
    this.cargando = true;
    this.cargandoCuenta = false;
    this.cargandoArbol = false;
    this.cargandoDocumentos = false;
    this.guardando = false;
    this.guardandoLiquidacion = false;
    this.prospecto = null;
    this.cuentaComercio = null;
    this.nodoSeleccionado = '';
    this.nodoRaizPublico = '';
    this.arbol = [];
    this.arbolRealCargado = false;
    this.documentosProspecto = [];
    this.liquidacionConsultada = false;
    this.liquidacionExistente = false;
    this.liquidacionRegistrada = false;
    this.modalLiquidacion = null;
    this.liquidacionCapturaExenta = false;
    this.liquidacionAutomaticaRequerida = false;
    this.configuracionesAgrupadoraIntentadas.clear();
    this.configurandoLiquidacionAgrupadora = false;
    this.errorLiquidacionAgrupadora = '';
    this.modalAccesos = null;
    this.modalDatosGenerales = false;
    this.cartaLiquidacionArchivo = null;
    this.caratulaEdcArchivo = null;
    this.cartaLiquidacionArchivoNombre = '';
    this.caratulaEdcArchivoNombre = '';
    this.documentosLiquidacionSubidos = false;
    this.accesosCompletadosPorNodo.clear();
    this.accesosPorNodo = {};
    this.perfilesEnviadosPorNodo = {};
    Object.keys(this.liquidacionPorNodo).forEach(key => delete this.liquidacionPorNodo[key]);
    this.accesosForm.reset({}, { emitEvent: false });
    //this.liquidacionForm.reset({}, { emitEvent: false });
    this.liquidacionForm.reset({ tipoCuenta: 'CLABE' }, { emitEvent: false });
    this.seguimientoNavigation.restartForNavigation().subscribe({
      next: () => { if (this.seguimientoVersion === version) this.cargarProspecto(); },
      error: () => {
        if (this.seguimientoVersion !== version) return;
        this.cargando = false;
        this.mostrarErrorProspecto('No fue posible iniciar el seguimiento. Abre nuevamente el enlace.');
      }
    });
  }

 alternarSeccionInformativa(seccion: 'comercio' | 'datos' | 'documentos'): void {
  if (
    (seccion === 'datos' && this.datosGeneralesBloqueadosPorEstatus) ||
    (
      (seccion === 'datos' || seccion === 'documentos') &&
      this.seccionesInformativasBloqueadasPorEstatus
    )
  ) {
    this.seccionInformativaAbierta = null;
    return;
  }

  this.seccionInformativaAbierta = this.seccionInformativaAbierta === seccion ? null : seccion;
    if (seccion === 'datos' && this.puedeActualizarDatosGenerales) {
      for (const tipo of ['DF','DC','REP'] as const) this.buscarLocalidadesDatos(tipo);
    }
    if (seccion === 'datos' && this.puedeActualizarDatosGenerales && !this.regimenesDatosCargados) {
      this.regimenesDatosCargados = true;
      this.regimenDatosService.getOpcionesConCodigo().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: items => { this.catalogoRegimenDatos = items; },
        error: () => { this.regimenesDatosCargados = false; this.mensajeDatosGenerales = 'No fue posible cargar el catálogo de régimen fiscal.'; }
      });
    }
  }

  get cuentaExternaPublica(): boolean {
    const datos = this.liquidacionForm.getRawValue();
    return !this.modoInterno && ['otros-bancos', 'otros-bancos-en-red'].includes(datos.cuentaFueraRed);
  }

  get mostrarReferenciaInstitucion(): boolean {
    return this.cuentaExternaPublica && this.liquidacionForm.controls.requiereReferenciaInstitucion.value;
  }

  actualizarReferenciaInstitucion(): void {
    if (this.modoInterno) return;
    if (!this.liquidacionForm.controls.requiereReferenciaInstitucion.value) {
      for (const campo of ['institutionReference', 'aditionalPhone', 'aditionalEmail', 'aditionalEmail2', 'aditionalEmail3'] as const) {
        this.liquidacionForm.controls[campo].setValue('', { emitEvent: false });
      }
    }
    for (const campo of ['institutionReference', 'aditionalEmail', 'aditionalEmail2', 'aditionalEmail3'] as const) {
      const control = this.liquidacionForm.controls[campo];
      control.setValidators(this.mostrarReferenciaInstitucion
        ? [campo === 'institutionReference' ? Validators.required : Validators.email] : []);
      control.updateValueAndValidity({ emitEvent: false });
    }
  }

  continuarLiquidacion(): void {
    if (!this.modoInterno && (!this.enlaceAutorizado || this.registroFinalizado)) return;
    const nodoLiquidacion = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    const aplicable = this.modoInterno ? this.nodoRequiereAccesos : !!nodoLiquidacion && this.nodoRequiereLiquidacion(nodoLiquidacion);
    if (!aplicable || this.errorProspecto || this.guardando || this.buscandoLiquidacionPendiente || !this.liquidacionConsultada || this.cargandoCuenta || this.guardandoLiquidacion) return;
    if (this.liquidacionCompleta) {
      if (!this.modoInterno) { void this.continuarSiguienteLiquidacion(); return; }
      this.abrirAccesos();
      return;
    }
    if (this.liquidacionPublicaBloqueada) return;
    if (!this.modoInterno && !this.tiposLiquidacionPermitidos.includes(this.liquidacionForm.controls.cuentaFueraRed.value)) {
      this.error = 'Selecciona el tipo de liquidación autorizado por el nodo raíz.'; return;
    }
    if (this.liquidacionForm.controls.cuentaFueraRed.value === 'en-red') {
      this.modalLiquidacion = 'en-red';
      return;
    }
    this.intentoGuardarLiquidacion = true;
    this.actualizarReferenciaInstitucion();
    this.liquidacionForm.markAllAsTouched();
    if (this.liquidacionForm.invalid) {
      this.error = 'Completa los campos obligatorios (*) de liquidación y corrige los datos inválidos antes de continuar.';
      this.pasoActivo = 'liquidacion';
      return;
    }
    if (this.validandoArchivos || this.erroresArchivos.carta || this.erroresArchivos.edc || !this.cartaLiquidacionArchivo || !this.caratulaEdcArchivo) {
      this.error = 'Adjunta la Carta de Pago a Participantes y la Carátula de Estado de Cuenta en PDF antes de continuar.';
      return;
    }
    const guid = this.texto(this.cuentaComercio?.['commerceGuid']).trim();
    //if (!guid) {
    if (this.modoInterno && !guid) {
      this.error = 'No se encontró el identificador del comercio para subir los documentos.';
      return;
    }
    const datos = this.liquidacionForm.getRawValue();
    if (!datos.idInstitution || (datos.tipoPersonaBeneficiario === 'moral' ? datos.giro === null : datos.idActivity === null)) {
      this.error = 'Selecciona el banco y el giro o actividad desde sus búsquedas antes de continuar.';
      return;
    }
    const tipo = datos.tipoPersonaBeneficiario === 'moral' ? 'PM' : 'PF';
    const nombre = (tipo === 'PM' ? [datos.nombreBeneficiario] : [datos.nombreBeneficiario, datos.apellidoPaternoBeneficiario, datos.apellidoMaternoBeneficiario]).filter(Boolean).join(' ').trim();
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    //const sirioId = nodo?.idSirio?.trim();
    const sirioId = nodo?.idSirio?.trim() ?? '';
    //if (!sirioId) {
    if (this.modoInterno && !sirioId) {
      this.error = 'No se encontró el idSirio del nodo seleccionado para registrar la cuenta de liquidación.';
      return;
    }
    const payload: RegistroLiquidacionPayload = {
      identifier: sirioId,
      nameAlias: nombre,
      cardNumberMask: datos.cuentaClabe,
      numberPhone: '',
      typeRegister: 'CL',
      email: datos.correoBeneficiario,
      typeTransfer: 1,
      fullName: nombre,
      nameInstitution: datos.nombreBanco,
      idInstitution: datos.idInstitution,
      razonSocial: tipo === 'PM' ? nombre : '',
      accountNumber: datos.accountNumber,
      beneficiaryType: tipo,
      show: true,
      aditionalData: {
        addressBank: { street: datos.direccionBanco },
        beneficiaryAddress: { street: datos.direccionBeneficiario },
        aditionalReferences: ['', '', ''],
        destinationCountry: '',
        intermediaryBank: '',
        bankName: datos.nombreBanco,
        bankPhone: datos.telefonoBanco,
        bankEmail: datos.emailBanco,
        currency: '484',
        ...(tipo === 'PM'
          ? { businessLine: `${datos.giro}|${datos.giroBeneficiario}` }
          : { businessActivity: `${datos.idActivity}|${datos.actividadBeneficiario}` }),
        typeAccount: tipo,
        ...(this.mostrarReferenciaInstitucion ? {
          institutionReference: datos.institutionReference,
          aditionalPhone: datos.aditionalPhone,
          aditionalEmail: datos.aditionalEmail,
          aditionalEmail2: datos.aditionalEmail2,
          aditionalEmail3: datos.aditionalEmail3
        } : {})
      }
    };

 if (!this.modoInterno) {
      const nodeRef = this.nodoSeleccionado.trim();

      if (!nodeRef) {
        this.error = 'Selecciona un nodo válido para registrar la liquidación.';
        return;
      }

      const carta = this.cartaLiquidacionArchivo;
      const caratula = this.caratulaEdcArchivo;

      if (!carta || !caratula) {
        this.error = 'Adjunta los dos documentos PDF.';
        return;
      }
const formData = new FormData();
      formData.append('nodeRef', nodeRef);
      formData.append(
        'dispersionAccount',
        datos.cuentaFueraRed === 'otros-bancos-en-red'
          ? 'OTHER_BANK_AND_NETWORK'
          : 'OTHER_BANK'
      );

      const {
        identifier,
        typeRegister,
        typeTransfer,
        show,
        ...datosLiquidacion
      } = payload;

      formData.append('datosLiquidacion', JSON.stringify(datosLiquidacion));
      formData.append('cartaLiquidacion', carta);
      formData.append('caratulaEstadoCuenta', caratula);

      this.error = '';
      this.guardandoLiquidacion = true;
      const version = this.consultaCuentaVersion;

      this.seguimientoProspectoService.guardarLiquidacion(formData)
        .pipe(finalize(() => { if (this.consultaCuentaVersion === version) this.guardandoLiquidacion = false; }))
       .subscribe({
  next: (respuesta) => {
    if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
    const resultado = respuesta as { success?: boolean };

    if (resultado?.success !== true) {
      this.liquidacionPermitidaPublica = false;
      this.error = 'El BFF no confirmó el registro de liquidación.';
      this.errorLiquidacion = this.error;
      return;
    }

    this.liquidacionPermitidaPublica = false;
    this.liquidacionRegistrada = true;
    this.guardandoLiquidacion = false;
    void this.continuarSiguienteLiquidacion();
  },
          error: error => {
            if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
            this.liquidacionPermitidaPublica = false;
            this.manejarErrorAutorizacionPublica(error);
            this.error =
              'No fue posible confirmar toda la operación. Reintenta la consulta: si la cuenta quedó guardada podrás continuar sin reenviarla.';
            this.errorLiquidacion = this.error;
          }
        });

      return;
    }

    this.error = '';
    this.guardandoLiquidacion = true;
    const documentos = this.documentosLiquidacionSubidos ? of([]) : this.preregistroDocumentosService.subirDocumentos([
      { guid, fileName: `${guid}_CARTA_LIQUIDACION.pdf`, file: this.cartaLiquidacionArchivo },
      { guid, fileName: `${guid}_CARATULA_EDO_CTA.pdf`, file: this.caratulaEdcArchivo }
    ], this.obtenerBearerConsulta(), { crearDirectorio: false });
    let dispersionActualizada = false;
    this.actualizarDatosComercioService.actualizarDispersion(
      guid, datos.cuentaFueraRed === 'otros-bancos-en-red' ? 'OTHER_BANK_AND_NETWORK' : 'OTHER_BANK',
      this.modoInterno ? this.obtenerBearerConsulta() : undefined
    ).pipe(
      tap(() => dispersionActualizada = true),
      switchMap(() => documentos),
      switchMap(respuestas => respuestas.some(respuesta => (respuesta as { success?: boolean } | null)?.success === false)
        ? throwError(() => new Error('No fue posible subir los documentos.'))
        : of(respuestas)),
      tap(() => this.documentosLiquidacionSubidos = true),
      switchMap(() => this.registroLiquidacionService.registrar(payload, this.modoInterno ? this.obtenerBearerConsulta() : undefined)),
      finalize(() => this.guardandoLiquidacion = false)
    ).subscribe({
      next: respuesta => {
        if (respuesta?.success === false) {
          this.error = respuesta.message || 'No fue posible registrar la cuenta de liquidación.';
          return;
        }
        this.liquidacionRegistrada = true;
        this.modalLiquidacion = 'guardada';
      },
      error: () => this.error = !dispersionActualizada
        ? 'No fue posible actualizar la cuenta de dispersión. Intenta nuevamente.'
        : this.documentosLiquidacionSubidos
        ? 'Los documentos se subieron, pero no fue posible registrar la cuenta de liquidación. Intenta nuevamente.'
        : 'No fue posible subir los documentos. El registro de liquidación aún no se ha enviado. Intenta nuevamente.'
    });
  }

  aceptarModalLiquidacion(): void {
    if (!this.modoInterno && (!this.enlaceAutorizado || this.registroFinalizado)) return;
 if (!this.modoInterno && this.modalLiquidacion === 'guardada') {
  if (!this.liquidacionRegistrada || this.guardandoLiquidacion) {
    this.error = 'La liquidación todavía no está confirmada.';
    return;
  }

  this.modalLiquidacion = null;
  void this.continuarSiguienteLiquidacion();
  return;
}
    if (!this.nodoRequiereAccesos || !this.modalLiquidacion || this.guardandoLiquidacion) return;
    if (!this.modoInterno && this.liquidacionCompleta) {
      this.modalLiquidacion = null;
      void this.continuarSiguienteLiquidacion();
      return;
    }
    if (this.modalLiquidacion === 'en-red') {
      if (this.liquidacionPublicaBloqueada) return;
      if (!this.modoInterno) {
  const nodeRef = this.nodoSeleccionado.trim();

  if (!nodeRef || !this.liquidacionConsultada || this.guardandoLiquidacion) {
    this.error = 'No se puede configurar la dispersión del nodo seleccionado.';
    return;
  }

  this.error = '';
  this.guardandoLiquidacion = true;
  const version = this.consultaCuentaVersion;

  this.seguimientoProspectoService.guardarDispersionEnRed(nodeRef)
  .pipe(finalize(() => { if (this.consultaCuentaVersion === version) this.guardandoLiquidacion = false; }))
  .subscribe({
    next: (respuesta) => {
      if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
      const resultado = respuesta as { success?: boolean };

      if (resultado?.success !== true) {
        this.liquidacionPermitidaPublica = false;
        this.error = 'El BFF no confirmó la configuración de dispersión.';
        this.errorLiquidacion = this.error;
        return;
      }

      this.liquidacionPermitidaPublica = false;
      this.liquidacionRegistrada = true;
      this.modalLiquidacion = null;
      this.guardandoLiquidacion = false;
      void this.continuarSiguienteLiquidacion();
    },
      error: error => {
        if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
        this.liquidacionPermitidaPublica = false;
        this.manejarErrorAutorizacionPublica(error);
        this.error =
          'No fue posible confirmar toda la operación. Reintenta la consulta para recuperar la dispersión y completar la transición pendiente.';
        this.errorLiquidacion = this.error;
      }
    });

  return;
}
      const guid = this.texto(this.cuentaComercio?.['commerceGuid']).trim();
      if (!guid) {
        this.error = 'No se encontró el identificador del comercio en el resumen.';
        return;
      }
      this.error = '';
      this.guardandoLiquidacion = true;
      this.actualizarDatosComercioService.actualizarDispersion(guid, 'NETWORK', this.modoInterno ? this.obtenerBearerConsulta() : undefined).pipe(
        finalize(() => this.guardandoLiquidacion = false)
      ).subscribe({
        next: () => {
          this.liquidacionRegistrada = true;
          this.modalLiquidacion = null;
          this.abrirAccesos();
        },
        error: () => this.error = 'No fue posible actualizar la cuenta de dispersión. Intenta nuevamente.'
      });
      return;
    }
    this.modalLiquidacion = null;
    this.abrirAccesos();
  }

  private cambiarOpcionLiquidacion(valor: string): void {
    if (this.liquidacionPublicaBloqueada) return;
    if (valor === 'en-red') this.modalLiquidacion = 'en-red';
    else this.opcionLiquidacionAnterior = valor;
    this.actualizarEstadoLiquidacion();
    this.actualizarValidadoresAccesos();
  }

  cancelarModalLiquidacion(): void {
    if (this.modalLiquidacion !== 'en-red' || this.guardandoLiquidacion) return;
    this.modalLiquidacion = null;
    this.liquidacionForm.controls.cuentaFueraRed.setValue(this.opcionLiquidacionAnterior, { emitEvent: false });
    this.actualizarEstadoLiquidacion();
    this.actualizarValidadoresAccesos();
    this.pasoActivo = 'liquidacion';
  }

  private abrirAccesos(): void {
    if (this.accesosPublicosBloqueados) return;
    if (!this.liquidacionCompleta || this.cargandoCuenta || !this.nodoRequiereAccesos) return;
    this.error = '';
    if (this.soloLiquidacion) {
      this.liquidacionGuardada.emit(this.liquidacionForm.controls.cuentaFueraRed.value);
      return;
    }
    this.pasoActivo = 'accesos';
    if (this.modoInterno) this.seccionInternaChange.emit('accesos');
    this.asegurarUsuarioActivo();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  seleccionarArchivoLiquidacion(event: Event, tipo: 'carta' | 'edc'): void {
    if (this.liquidacionPublicaBloqueada) return;
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0] ?? null;
    this.asignarArchivoLiquidacion(archivo, tipo);
  }

  soltarArchivoLiquidacion(event: DragEvent, tipo: 'carta' | 'edc'): void {
    if (this.liquidacionPublicaBloqueada) return;
    event.preventDefault();
    event.stopPropagation();
    const archivo = event.dataTransfer?.files?.[0] ?? null;
    this.asignarArchivoLiquidacion(archivo, tipo);
  }

  bloquearArrastreArchivo(event: DragEvent): void {
    event.preventDefault();
    event.stopPropagation();
  }

  @HostListener('document:dragover', ['$event'])
  prevenirDragoverDocumento(event: DragEvent): void {
    event.preventDefault();
  }

  @HostListener('document:drop', ['$event'])
  prevenirDropDocumento(event: DragEvent): void {
    event.preventDefault();
  }

  private async asignarArchivoLiquidacion(archivo: File | null, tipo: 'carta' | 'edc'): Promise<void> {
    if (!archivo || this.guardandoLiquidacion || this.validandoArchivos || this.liquidacionCompleta) return;
    this.validandoArchivos++;
    try {
      const cabecera = new TextDecoder().decode(await archivo.slice(0, 5).arrayBuffer());
      if (!/\.pdf$/i.test(archivo.name) || (archivo.type && archivo.type !== 'application/pdf') || cabecera !== '%PDF-') {
        this.erroresArchivos[tipo] = 'Solo se permiten archivos PDF válidos.';
        this.error = this.erroresArchivos[tipo];
        return;
      }
      this.error = '';
      this.erroresArchivos[tipo] = '';
      this.documentosLiquidacionSubidos = false;
      if (tipo === 'carta') {
        this.cartaLiquidacionArchivo = archivo;
        this.cartaLiquidacionArchivoNombre = archivo.name;
      } else {
        this.caratulaEdcArchivo = archivo;
        this.caratulaEdcArchivoNombre = archivo.name;
      }
    } catch {
      this.erroresArchivos[tipo] = 'No fue posible leer el archivo. Selecciona nuevamente el PDF.';
      this.error = this.erroresArchivos[tipo];
    } finally {
      this.validandoArchivos--;
    }
  }

  errorArchivoLiquidacion(tipo: 'carta' | 'edc'): string {
    if (this.erroresArchivos[tipo]) return this.erroresArchivos[tipo];
    const archivo = tipo === 'carta' ? this.cartaLiquidacionArchivo : this.caratulaEdcArchivo;
    return this.intentoGuardarLiquidacion && !archivo ? 'Debes adjuntar este documento en PDF.' : '';
  }

  volverLiquidacion(): void {
    if (this.liquidacionCompleta) return;
    this.pasoActivo = 'liquidacion';
    if (this.modoInterno) this.seccionInternaChange.emit('liquidacion');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  get seccionFinalAbierta(): 'liquidacion' | 'accesos' | null {
    return this.modoInterno ? this.seccionInterna : this.pasoActivo;
  }

  alternarSeccionFinal(seccion: 'liquidacion' | 'accesos'): void {
    if (this.modoInterno) {
      this.seccionInternaChange.emit(this.seccionInterna === seccion ? null : seccion);
      return;
    }
    if (seccion === 'liquidacion' ? this.liquidacionPublicaBloqueada : this.accesosPublicosBloqueados) return;
    if (seccion === 'liquidacion') this.volverLiquidacion();
    else if (this.liquidacionCompleta) this.abrirAccesos();
  }

  get accesosCompletos(): boolean {
    if (!this.nodoRequiereAccesos) return false;
    if (this.cuentaComercio?.['hasPlatformAccess'] === true) return true;
    const perfiles = this.perfilesEnviadosPorNodo[this.nodoSeleccionado] || [];
    return this.accesosCompletadosPorNodo.has(this.nodoSeleccionado)
      && this.usuariosAcceso.every(usuario => perfiles.includes(this.perfilAcceso(usuario.prefijo)));
  }

  nodoRegistroCompleto(id: string): boolean {
    if (id === this.nodoSeleccionado) return this.liquidacionCompleta && this.accesosCompletos;
    const liquidacion = this.liquidacionPorNodo[id];
    return !!liquidacion && (liquidacion.existente || liquidacion.registrada)
      && (liquidacion.cuenta?.['hasPlatformAccess'] === true || this.accesosCompletadosPorNodo.has(id));
  }

  private perfilAcceso(prefijo: string): RegistroAccesoPayload['idProfile'] {
    if (prefijo === 'controlador') return 9;
    if (prefijo === 'supervisor') return 8;
    if (prefijo === 'fac') return 7;
    if (prefijo === 'tkt') return 5;
    return 1;
  }

  private finalizarAccesosPublicos(): void {
    if (this.accesosPublicosBloqueados || !this.enlaceAutorizado || this.registroFinalizado || this.guardando || this.guardandoLiquidacion
      || this.cargandoCuenta || !this.nodoRequiereAccesos || this.accesosCompletos) return;
    this.actualizarValidadoresAccesos();
    this.accesosForm.markAllAsTouched();
    if (!this.liquidacionCompleta || this.accesosForm.invalid || !this.nodoSeleccionado) {
      this.error = 'Completa la liquidación y los datos de los accesos requeridos.';
      return;
    }
    if (!this.correosAccesosDisponibles()) {
  this.error =
    'Verifica que todos los correos electrónicos estén disponibles antes de enviar la información.';

  const pendiente = this.usuariosAcceso.find(usuario => {
    const prefijo = usuario.prefijo;
    const email = String(
      this.accesosForm.get(`${prefijo}Correo`)?.value ?? ''
    ).trim();
    const verificado = this.correosVerificados[prefijo];

    return (
      this.estadosCorreos[prefijo] !== 'disponible' ||
      verificado?.nodeRef !== this.nodoSeleccionado ||
      verificado?.email !== email
    );
  });

  if (pendiente) this.usuarioActivo = pendiente.prefijo;

  return;
}
    const nodeRef = this.nodoSeleccionado;
    const version = this.consultaCuentaVersion;
    const users = this.usuariosAcceso.map(usuario => {
      const value = (field: string) => String(this.accesosForm.get(`${usuario.prefijo}${field}`)?.value ?? '').trim();
      return { kind: usuario.prefijo, name: value('Nombre'), paternalSurname: value('Paterno'), maternalSurname: value('Materno'), email: value('Correo'), phoneNumber: value('Telefono') };
    });
    this.guardando = true;
    this.error = '';
    let completed = false;
    this.seguimientoProspectoService.guardarAccesos(nodeRef, users).pipe(
      tap(() => {
        if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
        this.accesosCompletadosPorNodo.add(nodeRef);
        this.cuentaComercio = { ...this.cuentaComercio, hasPlatformAccess: true };
      }),
      switchMap(result => {
        if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return of(undefined);
        completed = result.registration?.status === 'COMPLETED';
        return completed ? this.seguimientoProspectoService.completar(this.link) : of(undefined);
      }),
      finalize(() => { if (this.consultaCuentaVersion === version) this.guardando = false; })
    ).subscribe({
      next: () => {
        if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
        this.accesosCompletadosPorNodo.add(nodeRef);
        this.cuentaComercio = { ...this.cuentaComercio, hasPlatformAccess: true };
      this.registroFinalizado = completed;
this.guardando = false;

const nodo = this.buscarNodo(this.arbol, nodeRef);
this.modalAccesos = nodo?.nombre || 'este comercio';
      },
      error: error => {
        if (this.nodoSeleccionado !== nodeRef || this.consultaCuentaVersion !== version) return;
        this.accesosPermitidosPublicos = false;
        this.manejarErrorAutorizacionPublica(error);
        this.error = this.accesosCompletos
          ? 'Los accesos están confirmados, pero no fue posible confirmar la finalización. Contacta al administrador; no se repetirán los registros.'
          : 'No fue posible confirmar el registro de accesos. No se repetirán automáticamente las escrituras.';
      }
    });
  }

  finalizar(): void {
    if (!this.modoInterno) { this.finalizarAccesosPublicos(); return; }
    if (this.errorProspecto || this.guardandoLiquidacion || !this.nodoRequiereAccesos || this.guardando || this.accesosCompletos) return;
    this.error = '';
    const link = this.link.trim();
    if (!link && !this.modoInterno) {
      this.error = 'No se encontró el enlace de seguimiento del prospecto. No se enviaron los accesos.';
      return;
    }
    this.actualizarValidadoresAccesos();
    this.accesosForm.markAllAsTouched();
    this.guardarAccesosNodoActual();
    if (!this.liquidacionCompleta || this.accesosForm.invalid) {
      this.error = 'Completa todos los datos de los accesos requeridos. Si aparecen FAC y TKT, debes llenar ambos.';
      const incompleto = this.usuariosAcceso.find(usuario => ['Nombre', 'Paterno', 'Materno', 'Correo', 'ConfirmarCorreo', 'Telefono'].some(campo => this.accesosForm.get(`${usuario.prefijo}${campo}`)?.invalid) || this.accesosForm.hasError(`${usuario.prefijo}CorreosDistintos`));
      if (incompleto) this.usuarioActivo = incompleto.prefijo;
      return;
    }
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    if (!nodo?.idSirio || !nodo.levelType || ![3, 4, 5].includes(nodo.levelType)) {
      this.error = 'No se encontró el idSirio o el nivel del nodo en el árbol. No se enviaron los accesos.';
      return;
    }
    const nodoId = nodo.id;
    const enviados = this.perfilesEnviadosPorNodo[nodoId] ??= [];
    const solicitudes = this.usuariosAcceso.map(usuario => {
      const valor = (campo: string) => String(this.accesosForm.get(`${usuario.prefijo}${campo}`)?.value ?? '').trim();
      const payload: RegistroAccesoPayload = {
        sirioId: nodo.idSirio!, idAffiliationLevel: nodo.levelType!, idProfile: this.perfilAcceso(usuario.prefijo),
        name: valor('Nombre'), paternalSurname: valor('Paterno'), maternalSurname: valor('Materno'),
        email: valor('Correo'), phoneNumber: valor('Telefono')
      };
      return { prefijo: usuario.prefijo, payload };
    }).filter(solicitud => !enviados.includes(solicitud.payload.idProfile));
    this.guardando = true;
    let accesosEnviados = false;
    from(solicitudes).pipe(
      concatMap(solicitud => this.registroAccesosService.agregarUsuario(solicitud.payload).pipe(
        tap(() => {
          enviados.push(solicitud.payload.idProfile);
          this.bloquearAccesoEnviado(solicitud.prefijo);
        })
      )),
      toArray(),
      tap(() => accesosEnviados = true),
      switchMap(() => !this.modoInterno && (nodo.levelType === 5 || !this.siguienteNodoPendiente())
        ? this.seguimientoProspectoService.completar(link) : of(undefined)),
      tap(() => this.accesosCompletadosPorNodo.add(nodoId)),
      finalize(() => this.guardando = false)
    ).subscribe({
      complete: () => {
        if (!this.modoInterno && !this.siguienteNodoPendiente() && this.nodoRegistroCompleto(nodoId)) {
          this.cerrarPagina();
          return;
        }
        this.modalAccesos = nodo.nombre;
      },
      error: () => this.error = accesosEnviados
        ? 'Los accesos se enviaron, pero no fue posible completar el seguimiento. Reintenta; los accesos ya enviados no se enviarán nuevamente.'
        : 'No fue posible enviar todos los accesos de este nodo. Reintenta; los accesos ya enviados no se enviarán nuevamente.'
    });
  }

  private async continuarSiguienteAccesoPublico(): Promise<void> {
    if (this.modoInterno || this.buscandoLiquidacionPendiente || this.accesosPublicosBloqueados) return;
    const current = this.nodoSeleccionado, version = this.seguimientoVersion;
    this.buscandoLiquidacionPendiente = true;
    try {
      const flatten = (nodes: NodoProspecto[]): NodoProspecto[] => nodes.flatMap(n => [n, ...flatten(n.hijos || [])]);
      const nodes = flatten(this.arbol).filter(n => n.levelType
        ? [3, 4, 5].includes(n.levelType) : ['SUB AFILIADO', 'ENTIDAD', 'SUCURSAL'].includes(this.normalizar(n.nivel)));
      const index = nodes.findIndex(n => n.id === current);
      for (const node of [...nodes.slice(index + 1), ...nodes.slice(0, index)]) {
        const result = await firstValueFrom<unknown>(this.seguimientoProspectoService.consultarLiquidacionNodo(node.id).pipe(takeUntilDestroyed(this.destroyRef))) as {
          success?: boolean; hasPlatformAccess?: boolean; permissions?: {editAccess?: boolean};
        };
        if (current !== this.nodoSeleccionado || version !== this.seguimientoVersion || !this.enlaceAutorizado) return;
        if (result.success !== true || typeof result.hasPlatformAccess !== 'boolean') throw new Error('Progreso no confirmado');
        if (!result.hasPlatformAccess) {
          if (result.permissions?.editAccess !== true) throw new Error('Accesos no autorizados');
          this.buscandoLiquidacionPendiente = false;
          this.seleccionarNodo(node.id);
          return;
        }
      }
      this.pasoActivo = 'accesos';
    } catch (error) {
      if (current !== this.nodoSeleccionado || version !== this.seguimientoVersion) return;
      this.manejarErrorAutorizacionPublica(error);
      this.error = 'No fue posible consultar los accesos pendientes. Reintenta la consulta sin volver a registrar usuarios.';
    } finally { this.buscandoLiquidacionPendiente = false; }
  }

 aceptarModalAccesos(): void {
    if (this.modalAccesos === null) return;
    this.modalAccesos = null;

    if (!this.modoInterno) {
      if (this.registroFinalizado) {
        this.enlaceAutorizado = false;
        this.cerrarPagina();
        return;
      }

      void this.continuarSiguienteAccesoPublico();
      return;
    }


    const siguiente = this.siguienteNodoPendiente();
    if (siguiente) {
      if (this.modoInterno) this.nodoInternoChange.emit(siguiente.id);
      else this.seleccionarNodo(siguiente.id);
    } else if (!this.modoInterno && this.nodoRegistroCompleto(this.nodoSeleccionado)) {
      this.cerrarPagina();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  buscandoLiquidacionPendiente = false;

  async configurarLiquidacionAgrupadora(): Promise<void> {
    if (this.modoInterno || !this.enlaceAutorizado || this.errorProspecto ||
        !this.liquidacionCapturaExenta || !this.liquidacionAutomaticaRequerida ||
        this.permisosPublicosNodo !== this.nodoSeleccionado || this.estatusPublico !== 31 ||
        this.configurandoLiquidacionAgrupadora) return;
    const version = this.seguimientoVersion, actual = this.nodoSeleccionado;
    const vigente = () => version === this.seguimientoVersion && actual === this.nodoSeleccionado && this.enlaceAutorizado && !this.errorProspecto;
    this.configuracionesAgrupadoraIntentadas.add(actual);
    this.configurandoLiquidacionAgrupadora = true;
    this.errorLiquidacionAgrupadora = '';
    let confirmada = false;
    try {
      const respuesta = await firstValueFrom(this.seguimientoProspectoService.configurarLiquidacionAgrupadora(actual).pipe(
        takeUntil(this.nodeReadsCancelled), takeUntilDestroyed(this.destroyRef)
      ));
      if (!vigente()) return;
      if (respuesta.success !== true || respuesta.nodeConfirmed !== true) throw new Error('Liquidación no confirmada');
      confirmada = true;
    } catch (error) {
      if (!vigente()) return;
      this.manejarErrorAutorizacionPublica(error);
      this.errorLiquidacionAgrupadora = 'No fue posible confirmar la liquidación de esta entidad agrupadora. Reintenta para continuar.';
    } finally {
      if (version === this.seguimientoVersion) this.configurandoLiquidacionAgrupadora = false;
    }
    if (!confirmada || !vigente()) return;
    // Reconsultar los permisos y NETWORK confirmado. Nunca configurar las sucursales.
    this.consultarLiquidacionNodo();
  }

  private nodoRequiereLiquidacion(nodo: NodoProspecto): boolean {
    // Incluye agrupadoras para verificar su NETWORK; solo su captura manual está exenta.
    if (nodo.levelType != null) return [3, 4, 5].includes(Number(nodo.levelType));
    const nivel = this.normalizar(nodo.nivel);
    if (nivel.includes('CAJA') || nivel.includes('TERMINAL')) return false;
    return ['SUB AFILIADO', 'ENTIDAD', 'SUCURSAL'].some(tipo => nivel.includes(tipo));
  }

  private async siguienteNodoLiquidacionPendiente(): Promise<NodoProspecto | undefined> {
    const aplanar = (nodes: NodoProspecto[]): NodoProspecto[] => nodes.flatMap(node => [node, ...aplanar(node.hijos || [])]);
    const nodos = aplanar(this.arbol).filter(node => this.nodoRequiereLiquidacion(node));
    const indice = nodos.findIndex(node => node.id === this.nodoSeleccionado);
    const siguientes = [...nodos.slice(indice + 1), ...nodos.slice(0, Math.max(indice, 0))];
    for (const nodo of siguientes) {
      const respuesta = await firstValueFrom<unknown>(this.seguimientoProspectoService.consultarLiquidacionNodo(nodo.id).pipe(
        takeUntil(this.nodeReadsCancelled), takeUntilDestroyed(this.destroyRef)
      )) as { success?: boolean; dispersionAccount?: string; cuentaCLConfirmada?: boolean; liquidacionCapturaExenta?: boolean };
      if (respuesta.success !== true) throw new Error('Liquidación no confirmada');
      const completa = respuesta.dispersionAccount === 'NETWORK' ||
        respuesta.liquidacionCapturaExenta !== true && ['OTHER_BANK', 'OTHER_BANK_AND_NETWORK'].includes(respuesta.dispersionAccount || '') && respuesta.cuentaCLConfirmada === true;
      if (!completa) return nodo;
    }
    return undefined;
  }

  async continuarSiguienteLiquidacion(): Promise<void> {
    if (this.modoInterno || !this.enlaceAutorizado || this.errorProspecto || !this.liquidacionCompleta ||
        this.guardandoLiquidacion || this.guardando || this.cargandoCuenta || this.buscandoLiquidacionPendiente) return;
    const node = this.nodoSeleccionado, version = this.seguimientoVersion;
    this.buscandoLiquidacionPendiente = true;
    this.error = '';
   try {
  const aplanar = (
    nodos: NodoProspecto[]
  ): NodoProspecto[] =>
    nodos.flatMap(nodo => [
      nodo,
      ...aplanar(nodo.hijos || [])
    ]);

  const aplicables = aplanar(this.arbol).filter(
    nodo => this.nodoRequiereLiquidacion(nodo)
  );

  const indice = aplicables.findIndex(
    nodo => nodo.id === node
  );

  if (indice < 0) {
    throw new Error('Nodo de liquidación no disponible');
  }

  const siguiente = aplicables[indice + 1];

  if (
    node !== this.nodoSeleccionado ||
    version !== this.seguimientoVersion ||
    !this.enlaceAutorizado
  ) return;

  this.buscandoLiquidacionPendiente = false;

  if (siguiente) {
    this.seleccionarNodo(siguiente.id);
    this.pasoActivo = 'liquidacion';
  } else {
        // Reanudación: la finalización del BFF solo verifica el árbol y cambia el estatus.
        // No vuelve a registrar cuentas ni archivos. Tampoco depende de los accesos.
        this.buscandoLiquidacionPendiente = true;
        const actual = await firstValueFrom<unknown>(this.seguimientoProspectoService.consultarLiquidacionNodo(node).pipe(takeUntilDestroyed(this.destroyRef))) as { success?: boolean; status?: number };
        if (version !== this.seguimientoVersion || node !== this.nodoSeleccionado) return;
        if (actual.success !== true) throw new Error('Estado no confirmado');
        if (actual.status === 31) {
          const result = await firstValueFrom(this.seguimientoProspectoService.finalizarLiquidacion(node).pipe(takeUntilDestroyed(this.destroyRef)));
          if (version !== this.seguimientoVersion || node !== this.nodoSeleccionado) return;
          if (result.success !== true) throw new Error('Liquidación no confirmada');
          if (!result.complete) {
            const pendiente = await this.siguienteNodoLiquidacionPendiente();
            if (version !== this.seguimientoVersion || node !== this.nodoSeleccionado) return;
            this.buscandoLiquidacionPendiente = false;
            if (pendiente) { this.seleccionarNodo(pendiente.id); return; }
            throw new Error('Hay liquidaciones pendientes de confirmación');
          }
        }
        this.buscandoLiquidacionPendiente = false;
        const root = this.arbol[0];
        if (!root) throw new Error('Raíz no disponible');
        if (root.id !== this.nodoSeleccionado) this.seleccionarNodo(root.id);
        else this.consultarLiquidacionNodo();
      }
    } catch (error) {
      if (node !== this.nodoSeleccionado || version !== this.seguimientoVersion) return;
      this.manejarErrorAutorizacionPublica(error);
      this.error = 'No fue posible consultar la siguiente liquidación pendiente. Reintenta sin volver a enviar la cuenta guardada.';
    } finally { this.buscandoLiquidacionPendiente = false; }
  }

  private siguienteNodoPendiente(): NodoProspecto | undefined {
    const aplanar = (nodos: NodoProspecto[]): NodoProspecto[] =>
      nodos.flatMap(nodo => [nodo, ...aplanar(nodo.hijos ?? [])]);
    const nodos = aplanar(this.arbol);
    const indice = nodos.findIndex(nodo => nodo.id === this.nodoSeleccionado);
    const siguientes = [...nodos.slice(indice + 1), ...nodos.slice(0, indice)];
    return siguientes.find(nodo => {
      const requiereRegistro = nodo.levelType
        ? [3, 4, 5].includes(nodo.levelType)
        : ['SUB AFILIADO', 'ENTIDAD', 'SUCURSAL'].includes(this.normalizar(nodo.nivel));
      return requiereRegistro && !this.nodoRegistroCompleto(nodo.id);
    });
  }

  private bloquearAccesoEnviado(prefijo: string): void {
    for (const campo of ['Nombre', 'Paterno', 'Materno', 'Correo', 'ConfirmarCorreo', 'Telefono']) {
      this.accesosForm.get(`${prefijo}${campo}`)?.disable({ emitEvent: false });
    }
  }

  private cargarProspecto(): void {
    this.cargando = true;
    this.error = '';
    const version = this.seguimientoVersion;

    if (!this.modoInterno && this.link) {
      // Keep the entry token only in memory; reload resumes via the public cookie/context.
      const clean = new URL(window.location.href);
      clean.searchParams.delete('link');
      for (const key of ['prospectId', 'prospect', 'id']) clean.searchParams.delete(key);
      clean.pathname = clean.pathname.replace(/(\/(?:registro-prospecto|seguimiento))\/[^/]+\/?$/, '$1');
      window.history.replaceState(window.history.state, '', clean.pathname + clean.search + clean.hash);
    }

    this.prospectoService.obtenerProspecto(this.prospectId, this.enlaceVinculado ? '' : this.link).pipe(
      finalize(() => { if (this.seguimientoVersion === version) this.cargando = false; })
    ).subscribe({
      next: resp => {
        if (this.seguimientoVersion !== version) return;
        if (resp?.success !== true || !resp.accountResponse || typeof resp.accountResponse !== 'object') {
          this.mostrarErrorProspecto(resp?.error?.message || resp?.message || 'No fue posible validar el link del prospecto.');
          return;
        }
        this.enlaceVinculado = true;
        this.registroFinalizado = resp.registration?.status === 'COMPLETED';
        this.enlaceAutorizado = resp.linkAuthorized === true && !this.registroFinalizado;
        this.prospecto = resp.accountResponse;
        if (this.registroFinalizado) return;
        if (!this.enlaceAutorizado) {
          this.mostrarErrorProspecto('No fue posible autorizar el enlace de seguimiento.');
          return;
        }
        this.precargarDatosProspecto();
        if (this.enlaceAutorizado) {
          this.consultarCuentaComercio();
        }
      },
      error: respuesta => {
        if (this.seguimientoVersion !== version) return;
        this.mostrarErrorProspecto(respuesta?.error?.error?.message || respuesta?.error?.message || 'No fue posible validar el link del prospecto.');
      }
    });
  }

  private mostrarErrorProspecto(mensaje: string): void {
    this.errorProspecto = mensaje;
    this.enlaceAutorizado = false;
    this.prospecto = null;
  }

  cerrarPagina(): void {
    window.close();
    // Dar tiempo al cierre antes de salir del registro si el navegador lo bloquea.
    window.setTimeout(() => {
      if (!window.closed) this.salirPaginaEnBlanco();
    }, 100);
  }

  private salirPaginaEnBlanco(): void {
    window.location.replace('about:blank');
  }

  private precargarDatosProspecto(): void {
    if (!this.prospecto) return;

    this.arbol = this.construirArbol();
    this.nodoSeleccionado = this.arbol[0]?.id || '';

    this.accesosForm.patchValue({
      adminCorreo: this.texto(this.prospecto.email),
      adminConfirmarCorreo: this.texto(this.prospecto.email),
      adminTelefono: this.texto(this.prospecto.phoneNumber)
    }, { emitEvent: false });
  }

  get camposDatosGenerales(): string[] {
    return [
      ...(!this.modoInterno ? ['nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad'] : []),
      'tipoPersona', 'razonSocial', 'nombreComercial', 'rfc', 'regimenFiscal', 'giroComercial', 'descripcionGiro', 'mcc',
      'correo', 'telefono', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia',
      'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle', 'nombreRepresentante', 'apellidoPaternoRepresentante',
      'apellidoMaternoRepresentante', 'calleRepresentante', 'numeroExteriorRepresentante', 'numeroInteriorRepresentante',
      'codigoPostalRepresentante', 'coloniaRepresentante', 'municipioRepresentante', 'estadoRepresentante', 'correoRepresentante',
      'telefonoRepresentante', 'codigoPostalComercial', 'tipoVialidadComercial', 'nombreVialidadComercial', 'numeroExteriorComercial',
      'numeroInteriorComercial', 'coloniaComercial', 'localidadComercial', 'municipioComercial', 'entidadFederativaComercial',
      'entreCalleComercial', 'yCalleComercial', 'correoComercial', 'telefonoComercial'
    ];
  }

  get documentosVisibles(): DocumentoRequerido[] {
    return this.documentosProspecto.map((documento, index) => ({
      numero: index + 1,
      nombre: this.texto(documento.documentName || documento.name || documento.fileName) || `Documento ${index + 1}`,
      obligatorio: this.modoInterno,
      estado: documento.status === 'APPROVED' ? 'Aprobado' : documento.status === 'REJECTED' ? 'Rechazado'
        : documento.status === 'IN_REVIEW' ? 'En revisión' : documento.status || 'Sin estado confirmado',
      archivoNombre: this.texto(documento.originalName || documento.fileName || documento.documentName || documento.name),
      archivoUrl: this.modoInterno ? this.texto(documento.url || documento.fileUrl || documento.path) : '',
      archivoId: this.texto(documento.id || documento.documentID || documento.documentId),
      s3Key: this.modoInterno ? this.texto(documento.s3Key) : '',
      estatusRevision: this.estatusDocumento(documento)
    }));
  }

  get documentosCargados(): number {
    return this.documentosVisibles.filter(documento => !!(documento.archivoNombre || documento.archivoUrl)).length;
  }

  get documentosPendientes(): number {
    return Math.max(this.documentosVisibles.length - this.documentosCargados, 0);
  }

  private cargarFormulariosDesdeGet(): void {
    const datos = { ...(this.modoInterno ? this.prospecto ?? {} : {}), ...(this.cuentaComercio ?? {}) } as Record<string, unknown>;
    const direcciones = this.listaObjetos(datos['commerceAddress']);
    const fiscal = direcciones.find(direccion => this.texto(direccion['addressType']).toUpperCase() === 'DF') || direcciones[0] || {};
    const comercial = direcciones.find(direccion => this.texto(direccion['addressType']).toUpperCase() === 'DC') || fiscal;
    const contactos = this.listaObjetos(datos['contacts']);
    const representantes = contactos.filter(contacto => Number(contacto['type']) === 1);
    const representante = this.modoInterno ? (representantes[0] || contactos[0] || {}) : (representantes.length === 1 ? representantes[0] : {});
    const contactoComercial = contactos.find(contacto => Number(contacto['type']) === 2) || contactos[1] || {};

    this.comercioForm.patchValue({
      nivel: this.texto(datos['level'] || datos['levelType'] || datos['commerceType']) || 'Sucursal',
      tipoComercio: this.texto(datos['commerceType'] || datos['type']) || 'Sucursales de Grupo'
    }, { emitEvent: false });
    this.datosForm.patchValue({
      tipoPersona: this.texto(datos['typePerson'] || (!this.modoInterno ? datos['personType'] : '')) || (this.modoInterno ? 'PM' : ''),
      razonSocial: this.texto(datos['businessName']),
      nombreComercial: this.texto(datos['nameCommerce'] || datos['name']),
      nombre: this.texto(datos['name']),
      apellidoPaterno: this.texto(datos['paternalSurname'] || datos['patSurname']),
      apellidoMaterno: this.texto(datos['maternalSurname'] || datos['matSurname']),
      actividad: this.texto(datos['activityDescription']),
      actividadId: String(datos['idActivity'] ?? ''), giroId: String(datos['idBussinesLine'] ?? ''),
      rfc: this.texto(datos['rfc']),
      ...(!this.modoInterno ? {curp:this.texto(datos['curp']),
        telefonoAdicionalRepresentante:this.texto(representante['additionaPhoneNumber']),
        telefonoAdicionalComercial:this.texto(contactoComercial['additionaPhoneNumber'])} : {}),
      regimenFiscal: this.modoInterno ? this.texto(datos['fiscalRegime']) : String(datos['fiscalRegime'] ?? ''),
      giroComercial: this.texto(datos[this.modoInterno ? 'bussinesLineDescription' : 'businessLine']),
      descripcionGiro: this.texto(datos[this.modoInterno ? 'activityDescription' : 'bussinesLineDescription']),
      mcc: this.texto(datos['businessActivityCode']),
      correo: this.texto(this.modoInterno ? (contactoComercial['email'] || datos['email']) : datos['email']),
      telefono: this.texto(this.modoInterno ? (contactoComercial['phoneNumber'] || datos['phoneNumber']) : datos['phoneNumber']),
      codigoPostal: this.texto(fiscal['postalCode']),
      tipoVialidad: this.texto(fiscal['roadType']),
      nombreVialidad: this.texto(fiscal['roadName']),
      numeroExterior: this.texto(fiscal['extNum']),
      numeroInterior: this.texto(fiscal['intNum']),
      colonia: this.texto(fiscal['district'] || fiscal['location']),
      localidad: this.texto(fiscal['location']),
      municipio: this.texto(fiscal['municipality']),
      entidadFederativa: this.texto(fiscal['federativeEntity']),
      entreCalle: this.texto(fiscal['betweenStreet']),
      yCalle: this.texto(fiscal['andStreet']),
      nombreRepresentante: this.texto(representante['name']),
      apellidoPaternoRepresentante: this.texto(representante['paternalSurname']),
      apellidoMaternoRepresentante: this.texto(representante['maternalSurname']),
      correoRepresentante: this.texto(representante['email']),
      telefonoRepresentante: this.texto(representante['phoneNumber']),
      calleRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.['street']),
      numeroExteriorRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.['exteriorNumber']),
      numeroInteriorRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.['interiorNumber']),
      codigoPostalRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.['postalCode']),
      coloniaRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.[this.modoInterno ? 'suburb' : 'district']),
      municipioRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.['municipality']),
      estadoRepresentante: this.texto((representante['address'] as Record<string, unknown> | undefined)?.['state']),
      codigoPostalComercial: this.texto(comercial['postalCode']),
      tipoVialidadComercial: this.texto(comercial['roadType']),
      nombreVialidadComercial: this.texto(comercial['roadName']),
      numeroExteriorComercial: this.texto(comercial['extNum']),
      numeroInteriorComercial: this.texto(comercial['intNum']),
      coloniaComercial: this.texto(comercial['district'] || comercial['location']),
      localidadComercial: this.texto(comercial['location']),
      municipioComercial: this.texto(comercial['municipality']),
      entidadFederativaComercial: this.texto(comercial['federativeEntity']),
      entreCalleComercial: this.texto(comercial['betweenStreet']),
      yCalleComercial: this.texto(comercial['andStreet']),
      correoComercial: this.texto(contactoComercial['email'] || datos['email']),
      telefonoComercial: this.texto(contactoComercial['phoneNumber'] || datos['phoneNumber'])
    }, { emitEvent: false });
    this.comercioForm.disable({ emitEvent: false });
    this.datosForm.disable({ emitEvent: false });
    if (this.puedeActualizarDatosGenerales) {
      this.configurarValidadoresDatosGenerales();
      this.regimenesFiscales = [...new Set([this.datosForm.controls.regimenFiscal.value,...this.regimenesFiscales].filter(Boolean))];
      for (const tipo of ['DF','DC','REP']) {
        const suffix = tipo === 'DF' ? '' : tipo === 'DC' ? 'Comercial' : 'Representante';
        const colonia = this.datosForm.get('colonia'+suffix)?.value;
        this.localidadesDatos[tipo] = colonia ? [{colonia}] : [];
      }
      this.datosGeneralesOriginales = this.datosForm.getRawValue();
      this.mensajeDatosGenerales = '';
    }
    if (this.liquidacionForm.controls.beneficiarioIgualComercio.value) {
      this.sincronizarBeneficiarioDesdeComercio();
    } else {
      this.precargarCatalogoLiquidacion();
    }
  }

  private sincronizarBeneficiarioDesdeComercio(): void {
    const direccion = this.datosForm.getRawValue();
    const datos = { ...(this.modoInterno ? this.prospecto ?? {} : {}), ...(this.cuentaComercio ?? {}) } as Record<string, unknown>;
    if (!['PM', 'PF'].includes(this.texto(direccion.tipoPersona))) { this.limpiarDatosBeneficiario(); return; }
    const esMoral = this.texto(direccion.tipoPersona) === 'PM';
    const nombre = esMoral
      ? this.texto(direccion.razonSocial)
      : this.texto(direccion.nombre);
    const direccionCompleta = [
      direccion.tipoVialidad,
      direccion.nombreVialidad,
      direccion.numeroExterior,
      direccion.numeroInterior,
      direccion.colonia,
      direccion.municipio,
      direccion.entidadFederativa,
      direccion.codigoPostal
    ].filter(Boolean).join(' ');

    this.liquidacionForm.patchValue({
      tipoPersonaBeneficiario: esMoral ? 'moral' : 'fisica',
      nombreBeneficiario: nombre,
      apellidoPaternoBeneficiario: esMoral ? '' : this.texto(direccion.apellidoPaterno),
      apellidoMaternoBeneficiario: esMoral ? '' : this.texto(direccion.apellidoMaterno),
      correoBeneficiario: this.texto(datos['email']),
      direccionBeneficiario: direccionCompleta,
      rfcBeneficiario: this.texto(direccion.rfc),
    }, { emitEvent: false });
    this.precargarCatalogoLiquidacion();
  }

  private precargarCatalogoLiquidacion(): void {
    const datos = { ...(this.modoInterno ? this.prospecto ?? {} : {}), ...(this.cuentaComercio ?? {}) };
    const tipo: TipoPersonaBeneficiario = this.texto(datos['typePerson']).toUpperCase() === 'PM' ? 'moral' : 'fisica';
    const codigo = this.codigoCatalogo(tipo === 'moral' ? datos['businessActivityCode'] : datos['idActivity']);
    const version = ++this.consultaCatalogoVersion;
    this.errorCatalogoLiquidacion = '';
    this.liquidacionForm.patchValue({
      tipoPersonaBeneficiario: tipo,
      idActivity: tipo === 'fisica' ? codigo : null,
      giro: tipo === 'moral' ? codigo : null,
      actividadBeneficiario: tipo === 'fisica' ? this.texto(datos['activityDescription']) : '',
      giroBeneficiario: tipo === 'moral' ? this.texto(datos['bussinesLineDescription']) : ''
    }, { emitEvent: false });
    this.actualizarValidadoresBeneficiario(tipo);
    if (codigo === null) return;
    const campoId = tipo === 'moral' ? 'giro' : 'idActivity';
    const campoDescripcion = tipo === 'moral' ? 'giroBeneficiario' : 'actividadBeneficiario';
    const descripcionInicial = this.liquidacionForm.controls[campoDescripcion].value;
    if (descripcionInicial) return;
    const sigueVigente = () => version === this.consultaCatalogoVersion
      && this.liquidacionForm.controls.tipoPersonaBeneficiario.value === tipo
      && this.liquidacionForm.controls[campoId].value === codigo
      && this.liquidacionForm.controls[campoDescripcion].value === descripcionInicial;
    const consulta = tipo === 'moral'
      ? this.preRegistroService.getGirosByFamily(String(codigo), !this.modoInterno)
      : this.actividadesService.getActividades(!this.modoInterno);
    consulta.subscribe({
      next: respuesta => {
        if (!sigueVigente()) return;
        const entradas = this.entradasCatalogo(respuesta);
        const claves = tipo === 'moral' ? ['giro', 'idGiro', 'mcc', 'MCC', 'id', 'code'] : ['idcat_actividades', 'idActivity', 'id', 'code'];
        const entrada = entradas.find(item => claves.some(clave => this.codigoCatalogo(item[clave]) === codigo));
        const descripcion = entrada && ['descripcion', 'description', 'desGiro', 'actividad', 'activity', 'nombre', 'name', 'label'].map(clave => this.texto(entrada[clave])).find(Boolean);
        if (descripcion) this.liquidacionForm.controls[campoDescripcion].setValue(descripcion);
        else if (!descripcionInicial) this.errorCatalogoLiquidacion = 'No se encontró la descripción del catálogo. Selecciona la actividad o el giro con Buscar.';
      },
      error: () => {
        if (sigueVigente()) this.errorCatalogoLiquidacion = 'No fue posible consultar el catálogo. Usa Buscar para seleccionar la actividad o el giro.';
      }
    });
  }

  private entradasCatalogo(respuesta: unknown): Record<string, unknown>[] {
    if (Array.isArray(respuesta)) return this.listaObjetos(respuesta);
    if (!respuesta || typeof respuesta !== 'object') return [];
    const objeto = respuesta as Record<string, unknown>;
    for (const clave of ['rows', 'data', 'giros', 'catGiroResponse', 'result', 'response', 'items', 'list', 'content']) {
      const entradas = this.entradasCatalogo(objeto[clave]);
      if (entradas.length) return entradas;
    }
    return [objeto];
  }

  private limpiarDatosBeneficiario(): void {
    this.liquidacionForm.patchValue({
      nombreBeneficiario: '',
      apellidoPaternoBeneficiario: '',
      apellidoMaternoBeneficiario: '',
      correoBeneficiario: '',
      direccionBeneficiario: '',
      rfcBeneficiario: '',
      actividadBeneficiario: '',
      giroBeneficiario: '',
      idActivity: null,
      giro: null
    }, { emitEvent: false });
  }

  private listaObjetos(valor: unknown): Record<string, unknown>[] {
    return Array.isArray(valor)
      ? valor.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
      : [];
  }

  get documentosDelNodoDisponibles(): boolean {
    return this.modoInterno || (!!this.nodoSeleccionado && !!this.buscarNodo(this.arbol, this.nodoSeleccionado));
  }

  reintentarDocumentos(): void {
    if (!this.modoInterno && !this.cargandoDocumentos) this.consultarDocumentos();
  }

  private consultarDocumentos(commerceId = ''): void {
    if (!this.modoInterno && (!this.enlaceAutorizado || this.errorProspecto || !this.documentosDelNodoDisponibles)) return;
    if (this.modoInterno && !commerceId) return;

    this.cargandoDocumentos = true;
    this.errorDocumentos = '';
    const nodoId = this.nodoSeleccionado;
    const version = ++this.consultaDocumentosVersion;
    const sigueVigente = () => this.nodoSeleccionado === nodoId && this.consultaDocumentosVersion === version
      && (this.modoInterno || (this.enlaceAutorizado && !this.errorProspecto));
    const consulta: Observable<DocumentoProspectoApi[]> = this.modoInterno
      ? this.documentosService.consultarDocumentos(commerceId, this.obtenerBearerConsulta()).pipe(
        map(respuesta => respuesta.legalDocuments || respuesta.documents || [])
      )
      : this.seguimientoProspectoService.consultarDocumentos(this.nodoSeleccionado).pipe(
        map(respuesta => respuesta.documents.map(documento => ({
          id: documento.ref,
          name: documento.name ?? undefined,
          documentType: documento.documentType ?? undefined,
          status: documento.status ?? undefined
        })))
      );
    consulta.pipe(
      takeUntil(this.nodeReadsCancelled), takeUntilDestroyed(this.destroyRef),
      finalize(() => { if (sigueVigente()) this.cargandoDocumentos = false; })
    ).subscribe({
      next: documentos => {
        if (!sigueVigente()) return;
        this.documentosProspecto = documentos;
      },
      error: error => {
        if (!sigueVigente()) return;
        this.manejarErrorAutorizacionPublica(error);
        this.documentosProspecto = [];
        this.errorDocumentos = 'No fue posible consultar los documentos del comercio. Puedes continuar con la liquidación y los accesos.';
      }
    });
  }

  private estatusDocumento(documento: DocumentoProspectoApi): 'APPROVED' | 'REJECTED' | 'IN_REVIEW' | undefined {
    const estado = documento.status || documento.documentStatus;
    return estado === 'APPROVED' || estado === 'REJECTED' || estado === 'IN_REVIEW' ? estado : undefined;
  }

  modalDocumentoPublico: 'exito' | 'exito-documentacion' | 'error' | null = null;
  private continuacionDocumentalConfirmada: { version: number; nodo: string } | null = null;
  async cerrarModalDocumentoPublico(): Promise<void> {
    const continuar = this.modalDocumentoPublico === 'exito-documentacion' ? this.continuacionDocumentalConfirmada : null;
    this.continuacionDocumentalConfirmada = null;
    this.modalDocumentoPublico = null;
    this.mensajeDocumentoPublico = '';
    if (continuar && continuar.version === this.seguimientoVersion && continuar.nodo === this.nodoSeleccionado) {
      await this.navegarDocumentosPublicos();
    }
  }

  buscandoNodoDocumental = false;

  async continuarDocumentosPublicos(): Promise<void> {
    if (this.modoInterno || !this.enlaceAutorizado || this.errorProspecto || this.subiendoDocumentoPublico || this.buscandoNodoDocumental || this.cargandoDocumentos || this.modalDocumentoPublico === 'exito-documentacion') return;
    if (this.padreAgrupadorSeleccionado) {
      await this.navegarDocumentosPublicos(true);
      return;
    }
    const version = this.seguimientoVersion, actual = this.nodoSeleccionado;
    this.buscandoNodoDocumental = true;
    let navegar = false;
    try {
      const finalizacion = await firstValueFrom(
        this.seguimientoProspectoService.finalizarDocumentosNodo(actual).pipe(takeUntilDestroyed(this.destroyRef))
      );
      if (version !== this.seguimientoVersion || actual !== this.nodoSeleccionado || !this.enlaceAutorizado) return;
      if (finalizacion.success !== true) throw new Error('Finalización no confirmada');
      if (finalizacion.statusChanged === true && finalizacion.idStatus === 35) {
        this.continuacionDocumentalConfirmada = { version, nodo: actual };
        this.modalDocumentoPublico = 'exito-documentacion';
        this.mensajeDocumentoPublico = '';
      } else {
        navegar = true;
      }
    } catch (error) {
      if (version !== this.seguimientoVersion || actual !== this.nodoSeleccionado) return;
      this.manejarErrorAutorizacionPublica(error);
      this.mensajeDocumentoPublico = 'No fue posible finalizar la documentación. Intenta nuevamente.';
      this.modalDocumentoPublico = 'error';
    } finally { this.buscandoNodoDocumental = false; }
    if (navegar) await this.navegarDocumentosPublicos();
  }

    private async navegarDocumentosPublicos(desdeAgrupadora = false): Promise<void> {
    if (!this.enlaceAutorizado || this.buscandoNodoDocumental || this.subiendoDocumentoPublico) return;

    if (!desdeAgrupadora && this.esUltimaSucursalPublica) {
      this.cerrarPagina();
      return;
    }
    const aplanar = (nodes: NodoProspecto[]): NodoProspecto[] => nodes.flatMap(node => [node, ...aplanar(node.hijos || [])]);
    const nodos = aplanar(this.arbol);
    const index = nodos.findIndex(node => node.id === this.nodoSeleccionado);
    // Solo avanzar: los documentos en revisión no deben provocar un ciclo hacia nodos anteriores.
    const siguientes = nodos.slice(index + 1).filter(node =>
      node.nivel !== 'caja' && [3, 4, 5].includes(node.levelType ?? 0)
      && (!desdeAgrupadora || node.levelType === 5));
    const version = this.seguimientoVersion, actual = this.nodoSeleccionado;
    this.buscandoNodoDocumental = true;
    try {
      for (const nodo of siguientes) {
        const response = desdeAgrupadora ? null : await firstValueFrom(
          this.seguimientoProspectoService.consultarDocumentos(nodo.id).pipe(takeUntilDestroyed(this.destroyRef))
        );
        if (version !== this.seguimientoVersion || actual !== this.nodoSeleccionado || !this.enlaceAutorizado) return;
        if (!response || !response.documents.length || response.documents.some(documento => documento.status !== 'APPROVED')) {
          this.buscandoNodoDocumental = false;
          this.seleccionarNodo(nodo.id);
          this.seccionInformativaAbierta = 'documentos';
          return;
        }
      }
      this.mensajeDocumentoPublico = 'No se encontraron otros nodos con documentación pendiente en la consulta actual.';
    } catch (error) {
      if (version !== this.seguimientoVersion || actual !== this.nodoSeleccionado) return;
      this.manejarErrorAutorizacionPublica(error);
      this.mensajeDocumentoPublico = 'No fue posible consultar los documentos del siguiente nodo. Intenta nuevamente.';
      this.modalDocumentoPublico = 'error';
    } finally { this.buscandoNodoDocumental = false; }
  }

  numeroDocumentoPublico = 1;
  subiendoDocumentoPublico = false;
  mensajeDocumentoPublico = '';
  readonly tiposDocumentoPublico = [
    'Comprobante de domicilio', 'Acta constitutiva', 'INE', 'Contrato',
    'Imagen exterior', 'Imagen interior', 'Segunda imagen interior', 'Escritura',
    'Poder', 'Constancia fiscal', 'Firma electrónica', 'INE representante legal',
    'INE tercero', 'Carátula de estado de cuenta'
  ];

    get esUltimaSucursalPublica(): boolean {
    if (this.modoInterno || !this.enlaceAutorizado) return false;

    const aplanar = (nodes: NodoProspecto[]): NodoProspecto[] =>
      nodes.flatMap(node => [
        node,
        ...aplanar(node.hijos || [])
      ]);

    const sucursales = aplanar(this.arbol).filter(node =>
      node.levelType === 5 &&
      node.nivel !== 'caja'
    );

    return sucursales.length > 0 &&
      sucursales[sucursales.length - 1].id === this.nodoSeleccionado;
  }

  get padreAgrupadorSeleccionado(): boolean {
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    if (this.modoInterno || !nodo || this.arbol[0]?.id !== nodo.id || nodo.levelType !== 4) return false;
    const tipo = this.normalizar(this.texto(
      this.cuentaComercio?.['commerceType']
      || this.cuentaComercio?.['entityType']
      || this.cuentaComercio?.['type']
      || this.prospecto?.['commerceType']
    )).trim();
    if (['ENTIDAD AGRUPADORA CON AUDITOR', 'ENTIDAD AGRUPADORA CON SUPERVISOR'].includes(tipo)) return true;
    return this.usuariosAcceso.some(usuario => usuario.prefijo === 'controlador' || usuario.prefijo === 'supervisor');
  }

  get permiteCargaPublica(): boolean {
    const node = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    return !this.modoInterno && this.enlaceAutorizado && !!node && !this.padreAgrupadorSeleccionado
      && node.levelType !== 6 && node.nivel !== 'caja';
  }
  get documentosCargaPublica(): DocumentoRequerido[] {
    return [...this.tiposDocumentoPublico.map((nombre, index) => ({ numero: index + 1, nombre, obligatorio: false })), ...DOCUMENTOS_ADICIONALES];
  }
  async subirDocumentoPublico(event: { archivo: File; documento: DocumentoRequerido }): Promise<void> {
    const file = event.archivo;
    if (!file || !this.permiteCargaPublica || this.subiendoDocumentoPublico || this.buscandoNodoDocumental) return;
    if (!this.documentosCargaPublica.some(documento => documento.numero === event.documento.numero)) return;
    const adicional = documentoAdicional(event.documento.numero);
    if (adicional ? !archivoAdicionalValido(file, event.documento.numero) : (!file.size || file.size > 10 * 1024 * 1024 || !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type))) {
      if (adicional) { this.mensajeDocumentoPublico = `Selecciona un archivo ${event.documento.numero === 17 ? 'XLSM o XLSX' : adicional.extension.toUpperCase()} válido de hasta 10 MiB.`; return; }
      this.mensajeDocumentoPublico = 'Selecciona un PDF, PNG o JPEG de hasta 10 MiB.'; return;
    }
    const node = this.nodoSeleccionado, navigation = this.seguimientoVersion;
    this.subiendoDocumentoPublico = true;
    this.modalDocumentoPublico = null;
    try {
      const bytes = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const signature = event.documento.numero === 17 ? [80,75,3,4]
        : adicional?.extension === 'pdf' || file.type === 'application/pdf' ? [37,80,68,70,45]
        : file.type === 'image/png' ? [137,80,78,71,13,10,26,10] : [255,216,255];
      if (!signature.every((value, i) => bytes[i] === value)) throw new Error('Invalid signature');
    } catch {
      this.modalDocumentoPublico = 'error';
      this.subiendoDocumentoPublico = false;
      this.mensajeDocumentoPublico = adicional ? `El contenido del archivo no coincide con un ${event.documento.numero === 17 ? 'XLSM o XLSX' : adicional.extension.toUpperCase()} válido.` : 'El contenido del archivo no coincide con un PDF, PNG o JPEG válido.'; return;
    }
    this.numeroDocumentoPublico = event.documento.numero;
    if (node !== this.nodoSeleccionado || navigation !== this.seguimientoVersion || !this.permiteCargaPublica) { this.subiendoDocumentoPublico = false; return; }
    this.subiendoDocumentoPublico = true; this.errorDocumentos = ''; this.mensajeDocumentoPublico = '';
    defer(() => this.seguimientoProspectoService.subirDocumentoNodo(node, this.numeroDocumentoPublico, file)).pipe(
      finalize(() => { this.subiendoDocumentoPublico = false; }), takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: response => {
        if (this.nodoSeleccionado !== node || this.seguimientoVersion !== navigation) return;
        if (response.success !== true) { this.mensajeDocumentoPublico = 'No fue posible confirmar la carga del documento.'; this.modalDocumentoPublico = 'error'; return; }
        this.modalDocumentoPublico = 'exito';
        if (response.documentacion?.estado === 'actualizado' && response.documentacion.idStatus === 30) this.consultarCuentaNodoPublico();
        this.mensajeDocumentoPublico = 'Documento cargado. Su revisión corresponde al portal administrativo.';
        this.consultarDocumentos();
      },
      error: error => {
        if (this.nodoSeleccionado !== node || this.seguimientoVersion !== navigation) return;
        this.manejarErrorAutorizacionPublica(error);
        this.modalDocumentoPublico = 'error';
        this.mensajeDocumentoPublico = 'No fue posible confirmar la carga del documento.';
      }
    });
  }

  seleccionarArchivo(_event: Event, _documento: DocumentoRequerido): void {}

  validarArchivo(_documento: DocumentoRequerido, _estado: 'APPROVED' | 'REJECTED'): void {}

    verDocumentoProspecto(documento: DocumentoRequerido): void {
    if (!this.modoInterno) {
      this.errorDocumentos = '';

      if (!this.enlaceAutorizado || !this.nodoSeleccionado) {
        this.errorDocumentos = 'No hay una sesión de seguimiento válida.';
        return;
      }

     const documentRef = String(documento.archivoId ?? '');

      if (!documentRef) {
        this.errorDocumentos = 'No fue posible identificar el documento.';
        return;
      }

      const registro = this.documentosProspecto.find(item => item['ref'] === documentRef);
      if (documento.numero === 17 || ['17', 'CAT_COSTOS'].includes(String(registro?.documentType))
        || this.normalizar(documento.nombre) === this.normalizar('CATÁLOGO DE COSTOS')) {
        const node = this.nodoSeleccionado, navigation = this.seguimientoVersion;
        this.seguimientoProspectoService.descargarCatalogoNodo(node, documentRef).subscribe({
          next: response => {
            if (node !== this.nodoSeleccionado || navigation !== this.seguimientoVersion) return;
            const archivo = response.body;
            const mime = (response.headers.get('Content-Type') || archivo?.type || '').split(';')[0].trim().toLowerCase();
            const formato = FORMATOS_CATALOGO_COSTOS.find(item => item.mime === mime);
            if (!archivo?.size || !formato) { this.errorDocumentos = 'El archivo recibido no tiene un formato válido.'; return; }
            const disposition = response.headers.get('Content-Disposition') || '';
            let nombre = /filename\s*=\s*"([^"]+)"/i.exec(disposition)?.[1]
              || /filename\s*=\s*([^;]+)/i.exec(disposition)?.[1]?.trim();
            const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1];
            if (encoded) { try { nombre = decodeURIComponent(encoded); } catch { /* Use the plain filename if present. */ } }
            nombre = nombre?.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f\u007f]/g, '') || `catalogo-costos.${formato.extension}`;
            if (!nombre.toLowerCase().endsWith(`.${formato.extension}`)) {
              this.errorDocumentos = 'El nombre y el formato del archivo recibido no coinciden.'; return;
            }
            const url = URL.createObjectURL(archivo);
            const link = document.createElement('a');
            link.href = url; link.download = nombre; link.click();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          },
          error: () => {
            if (node === this.nodoSeleccionado && navigation === this.seguimientoVersion)
              this.errorDocumentos = 'No fue posible descargar el catálogo.';
          }
        });
        return;
      }

      const pestaña = window.open('about:blank', '_blank');

      if (!pestaña) {
        this.errorDocumentos = 'Permite las ventanas emergentes para visualizar el documento.';
        return;
      }

      try {
        pestaña.opener = null;
      } catch {
        // El navegador puede restringir esta propiedad.
      }

      this.seguimientoProspectoService
        .verDocumentoNodo(this.nodoSeleccionado, documentRef)
        .subscribe({
          next: archivo => {
            if (pestaña.closed) return;

            if (
              !archivo.size ||
              !['application/pdf', 'image/png', 'image/jpeg'].includes(archivo.type)
            ) {
              pestaña.close();
              this.errorDocumentos = 'El archivo recibido no tiene un formato válido.';
              return;
            }

            const url = URL.createObjectURL(archivo);

            pestaña.location.replace(url);

            setTimeout(() => URL.revokeObjectURL(url), 60000);
          },
          error: () => {
            if (!pestaña.closed) pestaña.close();
            this.errorDocumentos = 'No fue posible visualizar el documento.';
          }
        });

      return;
    }
    if (documento.s3Key) {
      this.documentosService
        .consultarUrlArchivo(documento.s3Key, this.obtenerBearerConsulta())
        .subscribe(url => window.open(url, '_blank', 'noopener'));
      return;
    }

    if (documento.archivoUrl) {
      window.open(documento.archivoUrl, '_blank', 'noopener');
    }
  }

  seleccionarNodo(id: string): void {
    if (
  !this.modoInterno &&
  this.configurandoLiquidacionAgrupadora
) return;
    if (this.buscandoLiquidacionPendiente || this.guardandoDatosGenerales || this.guardando || this.guardandoLiquidacion || this.validandoArchivos || this.subiendoDocumentoPublico || this.buscandoNodoDocumental) return;

    if (!this.modoInterno) {
  const nodo = this.buscarNodo(this.arbol, id);

  if (
    !this.enlaceAutorizado ||
    this.errorProspecto ||
    !nodo ||
    [6, 7].includes(nodo.levelType ?? 0) ||
    nodo.nivel === 'caja'
  ) return;
}
    this.error = '';
    if (id === this.nodoSeleccionado) return;
    this.nodeReadsCancelled.next();
    this.guardarAccesosNodoActual();
    if (this.nodoSeleccionado && this.nodoRequiereAccesos && this.liquidacionConsultada) {
      this.liquidacionPorNodo[this.nodoSeleccionado] = this.estadoLiquidacionActual();
    }
   this.nodoSeleccionado = id;
   if (
  this.datosGeneralesBloqueadosPorEstatus &&
  this.seccionInformativaAbierta === 'datos'
) {
  this.seccionInformativaAbierta = null;
}

if (!this.modoInterno) {
  for (const prefijo of ['admin', 'fac', 'tkt', 'controlador', 'supervisor']) {
    this.estadosCorreos[prefijo] = 'pendiente';
    delete this.correosVerificados[prefijo];
  }
}

this.mensajeDocumentoPublico = '';
    this.restaurarLiquidacionNodo();
    const accesos = this.accesosPorNodo[id];
    this.accesosForm.enable({ emitEvent: false });
    this.accesosForm.reset();
    if (accesos) this.accesosForm.patchValue(accesos, { emitEvent: false });
   if (!this.modoInterno) {
  for (const prefijo of ['admin', 'fac', 'tkt', 'controlador', 'supervisor']) {
    const control = this.accesosForm.get(`${prefijo}Correo`);
    if (control?.value) {
      control.setValue(control.value, { emitEvent: true });
    }
  }
}
    this.asegurarUsuarioActivo();
    this.actualizarValidadoresAccesos();
  }

  private estadoLiquidacionActual() {
    return {
      datos: this.liquidacionForm.getRawValue(),
      datosComercio: this.datosForm.getRawValue(),
      comercio: this.comercioForm.getRawValue(),
      documentos: this.documentosProspecto,
      cuenta: this.cuentaComercio,
      existente: this.liquidacionExistente,
      registrada: this.liquidacionRegistrada,
      paso: this.pasoActivo,
      carta: this.cartaLiquidacionArchivo,
      edc: this.caratulaEdcArchivo,
      documentosSubidos: this.documentosLiquidacionSubidos,
      erroresArchivos: { ...this.erroresArchivos },
      intentoGuardar: this.intentoGuardarLiquidacion,
      opcionAnterior: this.opcionLiquidacionAnterior
    };
  }

  private restaurarLiquidacionNodo(): void {
    const estado = this.liquidacionPorNodo[this.nodoSeleccionado];
    this.consultaCatalogoVersion++;
    this.consultaCuentaVersion++;
    this.consultaDocumentosVersion++;
    this.datosForm.reset(estado?.datosComercio, { emitEvent: false });
    this.comercioForm.reset(estado?.comercio, { emitEvent: false });
    this.documentosProspecto = this.modoInterno ? estado?.documentos ?? []
      : [];
    this.cargandoDocumentos = false;
    this.errorDocumentos = '';
    //this.liquidacionForm.reset(estado?.datos, { emitEvent: false });
    this.liquidacionForm.reset({
  ...estado?.datos,
  requiereReferenciaInstitucion: estado?.datos?.requiereReferenciaInstitucion === true || !!estado?.datos?.institutionReference,
  tipoCuenta: estado?.datos?.tipoCuenta || 'CLABE'
}, { emitEvent: false });
    this.actualizarReferenciaInstitucion();
    this.cuentaComercio = this.modoInterno ? estado?.cuenta ?? null : null;
    this.liquidacionConsultada = !!estado;
    this.liquidacionExistente = estado?.existente ?? false;
    this.liquidacionRegistrada = estado?.registrada ?? false;
    this.pasoActivo = estado?.paso ?? 'liquidacion';
    this.cartaLiquidacionArchivo = estado?.carta ?? null;
    this.caratulaEdcArchivo = estado?.edc ?? null;
    this.cartaLiquidacionArchivoNombre = this.cartaLiquidacionArchivo?.name ?? '';
    this.caratulaEdcArchivoNombre = this.caratulaEdcArchivo?.name ?? '';
    this.documentosLiquidacionSubidos = estado?.documentosSubidos ?? false;
    this.erroresArchivos = estado?.erroresArchivos ?? { carta: '', edc: '' };
    this.intentoGuardarLiquidacion = estado?.intentoGuardar ?? false;
    this.opcionLiquidacionAnterior = estado?.opcionAnterior ?? 'otros-bancos';
    this.errorLiquidacion = '';
    this.errorCatalogoLiquidacion = '';
    this.modalLiquidacion = null;
    this.modalAccesos = null;
    this.cargandoCuenta = false;
    this.actualizarEstadoLiquidacion();
    if (!this.modoInterno) this.consultarCuentaNodoPublico();
    else if (!estado && this.nodoRequiereAccesos) this.consultarLiquidacionNodo();
    if (!this.modoInterno && this.documentosDelNodoDisponibles) { this.documentosProspecto = []; this.consultarDocumentos(); }
  }

  private consultarCuentaNodoPublico(): void {
    this.permisosPublicosNodo = '';
    if (!this.enlaceAutorizado || this.errorProspecto || !this.documentosDelNodoDisponibles) return;
    const node = this.nodoSeleccionado, version = ++this.consultaInformacionVersion, navigation = this.seguimientoVersion;
    const vigente = () => version === this.consultaInformacionVersion && node === this.nodoSeleccionado
      && navigation === this.seguimientoVersion && this.enlaceAutorizado && !this.errorProspecto;
    this.cargandoCuenta = true;
    this.errorLiquidacion = '';
    let cargandoLiquidacion = false;
    this.seguimientoProspectoService.consultarCuenta(node).pipe(takeUntil(this.nodeReadsCancelled), takeUntilDestroyed(this.destroyRef),
      finalize(() => { if (vigente() && !cargandoLiquidacion) this.cargandoCuenta = false; })).subscribe({
      next: response => {
        if (!vigente()) return;
        const data = response as { success?: boolean; entityInfo?: Record<string, unknown> };
        if (data.success !== true || !data.entityInfo) { this.errorLiquidacion = 'No fue posible confirmar la cuenta del nodo.'; return; }
        this.cuentaComercio = data.entityInfo;
        this.cargarFormulariosDesdeGet();
        cargandoLiquidacion = this.nodoRequiereAccesos;
        this.consultarLiquidacionNodo();
      },
      error: error => {
        if (!vigente()) return;
        this.manejarErrorAutorizacionPublica(error);
        this.errorLiquidacion = 'No fue posible consultar la cuenta del nodo. Reintenta.';
      }
    });
  }

  reintentarLiquidacion(): void {
    if (this.cargandoCuenta || this.errorProspecto) return;
    if (!this.modoInterno) this.error = '';
    if (this.modoInterno || !this.documentosDelNodoDisponibles) this.consultarCuentaComercio();
    else this.consultarCuentaNodoPublico();
  }

  private consultarLiquidacionNodo(): void {
    this.permisosPublicosNodo = '';
    if (!this.modoInterno && (!this.enlaceAutorizado || this.errorProspecto)) return;
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    if (!nodo || !this.nodoRequiereAccesos) return;
    this.liquidacionConsultada = false;
    this.liquidacionExistente = false;
    this.liquidacionRegistrada = false;
    this.errorLiquidacion = '';
    if (!this.modoInterno) {
  const nodeRef = this.nodoSeleccionado.trim();

  if (!nodeRef) {
    this.errorLiquidacion = 'Selecciona un nodo válido.';
    return;
  }

  this.cargandoCuenta = true;
  const version = ++this.consultaCuentaVersion;

  this.seguimientoProspectoService.consultarLiquidacionNodo(nodeRef)
    .pipe(takeUntil(this.nodeReadsCancelled), takeUntilDestroyed(this.destroyRef), finalize(() => {
      if (this.consultaCuentaVersion === version) {
        this.cargandoCuenta = false;
      }
    }))
    .subscribe({
      next: respuesta => {
        if (this.consultaCuentaVersion !== version || this.nodoSeleccionado !== nodeRef || !this.enlaceAutorizado || this.errorProspecto) return;



        const datos = respuesta as {
         success?: boolean;
         liquidacionCapturaExenta?: boolean;
         liquidacionAutomaticaRequerida?: boolean;
         dispersionAccount?: string | null;

          cuentaCLConfirmada?: boolean | null;
          allowedLiquidationTypes?: string[];
          status?: number | null;
          permissions?: { editLiquidation?: boolean; editAccess?: boolean };
          hasPlatformAccess?: boolean | null;
          typeOfBusiness?: number | null;
        };

        if (datos.success !== true) {
          this.errorLiquidacion = 'No fue posible consultar la liquidación.';
          return;
        }

        this.estatusPublico = Number.isSafeInteger(datos.status) ? datos.status! : null;
        this.liquidacionCapturaExenta = datos.liquidacionCapturaExenta === true;
        this.liquidacionAutomaticaRequerida = datos.liquidacionAutomaticaRequerida === true;
        this.liquidacionPermitidaPublica = datos.permissions?.editLiquidation === true;
        this.accesosPermitidosPublicos = datos.permissions?.editAccess === true;
        this.permisosPublicosNodo = nodeRef;

        const opciones: Record<string, string> = {
          NETWORK: 'en-red',
          OTHER_BANK: 'otros-bancos',
          OTHER_BANK_AND_NETWORK: 'otros-bancos-en-red'
        };

        this.tiposLiquidacionPermitidos = (datos.allowedLiquidationTypes || []).map(mode => opciones[mode]).filter(Boolean);
        const dispersion = datos.dispersionAccount ?? '';
        const opcion = Object.prototype.hasOwnProperty.call(opciones, dispersion)
          ? opciones[dispersion]
          : undefined;

        this.cuentaComercio = { ...this.cuentaComercio, dispersionAccount: datos.dispersionAccount, hasPlatformAccess: datos.hasPlatformAccess, typeOfBusiness: datos.typeOfBusiness };
        this.liquidacionConsultada = true;
        this.liquidacionExistente = opcion === 'en-red'
          || (!!opcion && datos.cuentaCLConfirmada === true);
        this.liquidacionRegistrada = false;

        if (!opcion && !this.liquidacionForm.controls.cuentaFueraRed.dirty && !this.liquidacionPorNodo[nodeRef]?.datos) {
          this.liquidacionForm.controls.cuentaFueraRed.setValue('', { emitEvent: false });
        }
        if (opcion) {
          this.liquidacionForm.controls.cuentaFueraRed.setValue(
            opcion,
            { emitEvent: false }
          );
        }

        this.errorLiquidacion = '';
        this.actualizarEstadoLiquidacion();
        this.actualizarValidadoresAccesos();
        this.pasoActivo = this.liquidacionCompleta && !this.accesosPublicosBloqueados ? 'accesos' : 'liquidacion';


       const reanudar = this.reanudarEtapasPublicas;
this.reanudarEtapasPublicas = false;

        if (this.liquidacionAutomaticaRequerida && this.estatusPublico === 31) {
          this.cargandoCuenta = false;
          if (!this.configuracionesAgrupadoraIntentadas.has(nodeRef)) void this.configurarLiquidacionAgrupadora();
          return;
        }

      if (
  this.liquidacionCapturaExenta &&
  this.estatusPublico === 31 &&
  this.liquidacionCompleta
) {
  this.cargandoCuenta = false;

  const aplanar = (
    nodos: NodoProspecto[]
  ): NodoProspecto[] =>
    nodos.flatMap(n => [
      n,
      ...aplanar(n.hijos || [])
    ]);

  const aplicables = aplanar(this.arbol).filter(
    n => this.nodoRequiereLiquidacion(n)
  );

  const indice = aplicables.findIndex(
    n => n.id === this.nodoSeleccionado
  );

  if (indice >= 0) {
    const siguiente = aplicables[indice + 1];

    if (siguiente) {
      this.seleccionarNodo(siguiente.id);
    }
  }

  return;
}

        if (reanudar && this.estatusPublico === 31 && this.liquidacionCompleta) {
          this.cargandoCuenta = false;
          void this.continuarSiguienteLiquidacion();
        }
        if (this.mostrarAccesosPublicos && !this.accesosPublicosBloqueados && datos.hasPlatformAccess === true) {
          void this.continuarSiguienteAccesoPublico();
        }
      },
      error: error => {
        if (this.consultaCuentaVersion !== version || this.nodoSeleccionado !== nodeRef || !this.enlaceAutorizado || this.errorProspecto) return;
        this.manejarErrorAutorizacionPublica(error);
        this.errorLiquidacion = 'No fue posible consultar la liquidación. Reintenta.';
      }
    });

  return;
}
    if (!nodo.idSirio) {
      this.errorLiquidacion = 'No se encontró el idSirio del nodo seleccionado.';
      return;
    }
    this.cargandoCuenta = true;
    const version = ++this.consultaCuentaVersion;
    this.cuentaComercioService.consultarCuenta(nodo.idSirio, this.obtenerBearerConsulta()).pipe(
      finalize(() => {
        if (this.consultaCuentaVersion === version) this.cargandoCuenta = false;
      })
    ).subscribe({
      next: respuesta => {
        if (this.consultaCuentaVersion !== version) return;
        if (respuesta.success === false) {
          this.errorLiquidacion = respuesta.error?.message || respuesta.message || 'No fue posible consultar la cuenta del nodo.';
          return;
        }
        this.cuentaComercio = this.extraerCuenta(respuesta);
        this.validarLiquidacionDesdeCuenta();
        this.cargarFormulariosDesdeGet();
      },
      error: () => {
        if (this.consultaCuentaVersion === version) this.errorLiquidacion = 'No fue posible consultar la cuenta del nodo. Reintenta la consulta.';
      }
    });
  }

  get validarCuentasFacTkt(): boolean {
    return !this.modoInterno && this.usuariosAcceso.some(u => u.prefijo === 'fac')
      && this.usuariosAcceso.some(u => u.prefijo === 'tkt');
  }

  get usuariosAcceso(): UsuarioAccesoConfig[] {
    if (!this.nodoRequiereAccesos) return [];
    const tipoComercio = Number(this.cuentaComercio?.['typeOfBusiness']);
    if (tipoComercio === 5 || tipoComercio === 17) {
      const prefijo = tipoComercio === 5 ? 'controlador' : 'supervisor';
      return this.usuariosAgrupadora.filter(usuario => usuario.prefijo === prefijo);
    }
    if (this.liquidacionForm.controls.cuentaFueraRed.value === 'otros-bancos-en-red') return this.usuariosFacTkt;
    return this.usuariosBase;
  }

  get contextoSirio(): string {
    return this.texto(this.buscarNodo(this.arbol, this.nodoSeleccionado)?.idSirio)
      || this.texto(this.cuentaComercio?.['idSirio'])
      || this.texto(this.prospecto?.['idSirio'])
      || this.texto(this.prospecto?.id)
      || this.prospectId
      || 'ND';
  }

  get contextoNombre(): string {
    return this.texto(this.cuentaComercio?.['nameCommerce'])
      || this.texto(this.cuentaComercio?.['businessName'])
      || this.texto(this.buscarNodo(this.arbol, this.nodoSeleccionado)?.nombre)
      || this.texto(this.prospecto?.nameCommerce)
      || this.texto(this.prospecto?.businessName)
      || 'Comercio';
  }

  get contextoNivel(): string {
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    const niveles: Record<number, string> = { 3: 'Sub-afiliado', 4: 'Entidad', 5: 'Sucursal', 6: 'Caja' };
    if (nodo?.levelType && niveles[nodo.levelType]) return niveles[nodo.levelType];
    if (nodo?.nivel) return nodo.nivel.charAt(0).toUpperCase() + nodo.nivel.slice(1);
    return this.texto(this.cuentaComercio?.['commerceType'])
      || this.texto(this.cuentaComercio?.['entityType'])
      || this.texto(this.prospecto?.['commerceType'])
      || 'Comercio';
  }

  get rutaSeleccionada(): string {
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado) || this.arbol[0];
    if (!nodo) return 'Ubicación pendiente';
    return `${nodo.nivel} - ${nodo.nombre}`;
  }

  get pasosFinalesBloqueadosPorEstatus(): boolean {
    return !this.modoInterno && (this.permisosPublicosNodo !== this.nodoSeleccionado
      || this.estatusPublico === null || [25, 26].includes(this.estatusPublico));
  }

  get nodoRequiereAccesos(): boolean {
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    if (nodo?.levelType) return [3, 4, 5].includes(nodo.levelType);
    const nivel = this.normalizar(this.texto(nodo?.nivel));
    if (nivel.includes('CAJA') || nivel.includes('TERMINAL')) return false;
    return nivel.includes('SUB AFILIADO')
      || nivel.includes('ENTIDAD')
      || nivel.includes('SUCURSAL');
  }

  get municipioSeleccionado(): string {
    return this.texto(this.cuentaComercio?.['municipality'])
      || this.texto(this.cuentaComercio?.['city'])
      || this.texto(this.prospecto?.['city'])
      || 'ND';
  }

  get esSucursalAgrupadora(): boolean {
    const texto = `${this.contextoNivel} ${this.texto(this.cuentaComercio?.['commerceType'])}`.toLowerCase();
    return texto.includes('agrup') || texto.includes('grupo');
  }

  private actualizarEstadoLiquidacion(): void {
    const requiereDatos = ['otros-bancos', 'otros-bancos-en-red', 'si'].includes(this.liquidacionForm.controls.cuentaFueraRed.value);
    const controles = [
      this.liquidacionForm.controls.tipoPersonaBeneficiario,
      this.liquidacionForm.controls.nombreBeneficiario,
      this.liquidacionForm.controls.apellidoPaternoBeneficiario,
      this.liquidacionForm.controls.apellidoMaternoBeneficiario,
      this.liquidacionForm.controls.correoBeneficiario,
      this.liquidacionForm.controls.direccionBeneficiario,
      this.liquidacionForm.controls.rfcBeneficiario,
      this.liquidacionForm.controls.actividadBeneficiario,
      this.liquidacionForm.controls.giroBeneficiario,
      this.liquidacionForm.controls.tipoCuenta,
      this.liquidacionForm.controls.cuentaClabe,
      this.liquidacionForm.controls.nombreBanco,
      this.liquidacionForm.controls.direccionBanco,
      this.liquidacionForm.controls.telefonoBanco,
      this.liquidacionForm.controls.emailBanco,
    ];

    if (!requiereDatos) {
      controles.forEach(control => {
        control.clearValidators();
        control.disable({ emitEvent: false });
        control.updateValueAndValidity({ emitEvent: false });
      });
      this.actualizarValidadoresAccesos();
      return;
    }

    controles.forEach(control => control.enable({ emitEvent: false }));
    this.liquidacionForm.controls.tipoPersonaBeneficiario.setValidators([Validators.required]);
    this.liquidacionForm.controls.nombreBeneficiario.setValidators([Validators.required]);
    this.liquidacionForm.controls.correoBeneficiario.setValidators([Validators.required, Validators.email]);
    this.liquidacionForm.controls.direccionBeneficiario.setValidators([Validators.required]);
    this.liquidacionForm.controls.rfcBeneficiario.setValidators([Validators.required, this.rfcValidator()]);
    this.liquidacionForm.controls.tipoCuenta.setValidators([Validators.required]);
    this.liquidacionForm.controls.cuentaClabe.setValidators([Validators.required]);
    this.liquidacionForm.controls.nombreBanco.setValidators([Validators.required]);
    this.liquidacionForm.controls.direccionBanco.setValidators([Validators.required]);
    this.liquidacionForm.controls.telefonoBanco.setValidators([Validators.required, Validators.pattern(/^\d{10}$/)]);
    this.liquidacionForm.controls.emailBanco.setValidators([Validators.required, Validators.email]);
    this.actualizarValidadoresBeneficiario(this.liquidacionForm.controls.tipoPersonaBeneficiario.value as TipoPersonaBeneficiario);
    controles.forEach(control => control.updateValueAndValidity({ emitEvent: false }));
    this.actualizarValidadorCuentaLiquidacion();
    this.actualizarValidadoresAccesos();
  }

  private actualizarValidadoresBeneficiario(tipo: TipoPersonaBeneficiario): void {
    if (tipo === 'moral') this.liquidacionForm.controls.idActivity.setValue(null, { emitEvent: false });
    else this.liquidacionForm.controls.giro.setValue(null, { emitEvent: false });
    const apellidosRequeridos = tipo === 'fisica';
    this.liquidacionForm.controls.apellidoPaternoBeneficiario.setValidators(apellidosRequeridos ? [Validators.required] : []);
    this.liquidacionForm.controls.apellidoMaternoBeneficiario.setValidators(apellidosRequeridos ? [Validators.required] : []);
    this.liquidacionForm.controls.actividadBeneficiario.setValidators(tipo === 'fisica' ? [Validators.required] : []);
    this.liquidacionForm.controls.giroBeneficiario.setValidators(tipo === 'moral' ? [Validators.required] : []);
    this.liquidacionForm.controls.rfcBeneficiario.setValidators([Validators.required, this.rfcValidator()]);

    [
      this.liquidacionForm.controls.apellidoPaternoBeneficiario,
      this.liquidacionForm.controls.apellidoMaternoBeneficiario,
      this.liquidacionForm.controls.actividadBeneficiario,
      this.liquidacionForm.controls.giroBeneficiario,
      this.liquidacionForm.controls.rfcBeneficiario
    ].forEach(control => control.updateValueAndValidity({ emitEvent: false }));
  }

  private actualizarValidadorCuentaLiquidacion(): void {
    const control = this.liquidacionForm.controls.cuentaClabe;
    const tipoCuenta = this.liquidacionForm.controls.tipoCuenta.value;
    const validadores = tipoCuenta === 'Tarjeta'
      ? [Validators.required, this.numeroCuentaValidator(16, 'tarjetaInvalida')]
      : [Validators.required, this.numeroCuentaValidator(18, 'clabeInvalida')];

    control.setValidators(validadores);
    control.updateValueAndValidity({ emitEvent: false });
  }

  private camposCoincidenValidator(campo: string, confirmacion: string, errorKey: string): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const origen = control.get(campo)?.value;
      const destino = control.get(confirmacion)?.value;
      if (!origen || !destino || origen === destino) return null;
      return { [errorKey]: true };
    };
  }

  private numeroCuentaValidator(longitud: number, errorKey: string): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.value ?? ''}`;
      if (!valor) return null;
      return new RegExp(`^\\d{${longitud}}$`).test(valor) ? null : { [errorKey]: true };
    };
  }

  private rfcValidator(): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const valor = `${control.value ?? ''}`.trim().toUpperCase();
      if (!valor) return null;
      return /^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(valor) ? null : { rfcInvalido: true };
    };
  }

  texto(valor: unknown): string {
    return typeof valor === 'string' ? valor : '';
  }

  private manejarErrorAutorizacionPublica(error: unknown): void {
    if (this.modoInterno) return;
    const respuesta = error as { status?: number; error?: { code?: string } };
    const code = respuesta.error?.code;
    if (respuesta.status === 401 || respuesta.status === 403 || code === 'SEGUIMIENTO_STATUS_FORBIDDEN') {
      this.permisosPublicosNodo = '';
      this.liquidacionPermitidaPublica = false;
      this.accesosPermitidosPublicos = false;
    }
    if (code === 'SEGUIMIENTO_STATUS_FORBIDDEN') return;
    if (respuesta.status === 401 && ['SEGUIMIENTO_SESSION_EXPIRED', 'SEGUIMIENTO_SESSION_REQUIRED'].includes(code ?? '')) {
      this.mostrarErrorProspecto('La sesión de seguimiento venció o ya no está disponible. Abre nuevamente el enlace para verificar el acceso.');
    } else if (respuesta.status === 403 && code === 'SEGUIMIENTO_SCOPE_INVALID') {
      this.mostrarErrorProspecto('No fue posible verificar que el nodo pertenece a este seguimiento. Abre nuevamente el enlace para actualizar el contexto autorizado.');
    } else if (respuesta.status === 403 && ['SEGUIMIENTO_LINK_REQUIRED', 'SEGUIMIENTO_CONTEXT_INVALID'].includes(code ?? '')) {
      this.mostrarErrorProspecto('No se pudo validar la autorización de este seguimiento. Abre nuevamente el enlace para verificar el acceso.');
    }
    // Los errores del proveedor o de una consulta no prueban que el enlace venció.
    // Los permisos de escritura quedan revocados hasta una consulta autorizada correcta.
  }

  consultarCuentaComercio(): void {
   if (!this.modoInterno) {
  if (!this.enlaceAutorizado || this.registroFinalizado) return;
  if (this.cargandoCuenta) return;
  if (this.arbolRealCargado) { this.consultarLiquidacionNodo(); return; }

  this.cargandoCuenta = true;
  this.errorLiquidacion = '';
  this.liquidacionConsultada = false;
  const version = ++this.consultaCuentaVersion;

  this.seguimientoProspectoService.consultarCuenta()
    .pipe(finalize(() => { if (this.consultaCuentaVersion === version) this.cargandoCuenta = false; }))
    .subscribe({
      next: respuesta => {
        if (this.consultaCuentaVersion !== version) return;
        const datos = respuesta as {
          success?: boolean;
          entityInfo?: Record<string, unknown>;
        };

        if (datos.success !== true || !datos.entityInfo) {
          this.errorLiquidacion =
            'No fue posible consultar la cuenta del comercio.';
          return;
        }

        this.cuentaComercio = this.extraerCuenta(respuesta);
        this.cargarFormulariosDesdeGet();
        this.consultarArbolPublico();
      },
      error: error => {
        if (this.consultaCuentaVersion !== version) return;
        this.manejarErrorAutorizacionPublica(error);
        this.errorLiquidacion =
          'No fue posible consultar la cuenta del comercio.';
      }
    });

  return;
}
    if (this.cargandoCuenta) return;
    if (this.arbolRealCargado) {
      this.consultarLiquidacionNodo();
      return;
    }
    const sirioId = this.texto(this.prospecto?.['idSirio'])
      || this.texto(this.prospecto?.id)
      || this.prospectId;
    if (!sirioId) return;

    this.cargandoCuenta = true;
    this.errorLiquidacion = '';
    this.liquidacionRegistrada = false;
    this.liquidacionConsultada = false;
    this.liquidacionExistente = false;
    this.cuentaComercioService.consultarCuenta(sirioId, this.obtenerBearerConsulta()).pipe(
      finalize(() => this.cargandoCuenta = false)
    ).subscribe({
      next: respuesta => {
        if (respuesta.success === false) {
          this.cuentaComercio = null;
          this.errorLiquidacion = respuesta.error?.message || respuesta.message || 'No fue posible consultar la cuenta del comercio. Reintenta la consulta.';
          return;
        }
        this.cuentaComercio = this.extraerCuenta(respuesta);
        this.validarLiquidacionDesdeCuenta();
        this.cargarFormulariosDesdeGet();
        this.arbol = this.construirArbol();
        this.nodoSeleccionado = this.arbol[0]?.id || '';
        this.consultarArbolReal(sirioId);
      },
      error: () => {
        this.cuentaComercio = null;
        this.errorLiquidacion = 'No fue posible consultar la cuenta del comercio. Reintenta la consulta.';
      }
    });
  }

get liquidacionCompleta(): boolean {
  if (!this.modoInterno && this.liquidacionCapturaExenta) {
    return this.liquidacionConsultada && this.permisosPublicosNodo === this.nodoSeleccionado
      && this.cuentaComercio?.['dispersionAccount'] === 'NETWORK';
  }
  return this.liquidacionConsultada && (this.liquidacionExistente || this.liquidacionRegistrada);
}

  private validarLiquidacionDesdeCuenta(): void {
    const dispersion = this.texto(this.cuentaComercio?.['dispersionAccount']).trim();
    const opciones: Record<string, string> = {
      NETWORK: 'en-red',
      OTHER_BANK: 'otros-bancos',
      OTHER_BANK_AND_NETWORK: 'otros-bancos-en-red'
    };
    const opcion = Object.prototype.hasOwnProperty.call(opciones, dispersion) ? opciones[dispersion] : undefined;
    this.liquidacionExistente = !!opcion;
    this.liquidacionRegistrada = false;
    this.liquidacionConsultada = true;
    this.errorLiquidacion = '';
    this.liquidacionForm.controls.cuentaFueraRed.setValue(opcion || 'otros-bancos', { emitEvent: false });
    this.actualizarEstadoLiquidacion();
    this.actualizarValidadoresAccesos();
    this.pasoActivo = this.liquidacionExistente ? 'accesos' : 'liquidacion';
    this.asegurarUsuarioActivo();
  }

  private extraerCuenta(respuesta: unknown): Record<string, unknown> {
    if (!respuesta || typeof respuesta !== 'object' || Array.isArray(respuesta)) return {};
    const objeto = respuesta as Record<string, unknown>;
    const contenido = [objeto['entityInfo'], objeto['account'], objeto['data']]
      .find(item => item && typeof item === 'object' && !Array.isArray(item));
    if (!contenido) return objeto;
    const cuenta = this.extraerCuenta(contenido);
    // El GET puede enviar estos datos junto a entityInfo, account o data.
    // Los valores de la cuenta tienen prioridad sobre los del contenedor.
    return {
      ...cuenta,
      typeOfBusiness: cuenta['typeOfBusiness'] ?? objeto['typeOfBusiness'],
      hasPlatformAccess: cuenta['hasPlatformAccess'] ?? objeto['hasPlatformAccess'],
    };
  }

  private obtenerBearerConsulta(): string {
    if (!this.modoInterno && this.link) return this.prospectoBearerToken;

    return this.sessionAuth.getToken()
      || (this.modoInterno ? '' : this.prospectoBearerToken);
  }

  private construirArbol(): NodoProspecto[] {
    const nombre = this.contextoNombre;
    const nivel = this.contextoNivel || 'Sucursal';
    const id = this.contextoSirio;
    const caja = this.texto(this.cuentaComercio?.['terminalName'])
      || this.texto(this.prospecto?.['terminalName']);

    const raiz: NodoProspecto = {
      id,
      nombre,
      nivel,
      idSirio: id,
      nodeID: this.texto(this.cuentaComercio?.['nodeID']) || this.texto(this.prospecto?.['nodeID']),
      commerceGuid: this.prospectId
    };

    if (caja) {
      raiz.hijos = [{
        id: `${id}-caja`,
        nombre: caja,
        nivel: 'Caja'
      }];
    }

    return [raiz];
  }

  private buscarNodo(nodos: NodoProspecto[], id: string): NodoProspecto | undefined {
    for (const nodo of nodos) {
      if (nodo.id === id) return nodo;
      const hijo = this.buscarNodo(nodo.hijos ?? [], id);
      if (hijo) return hijo;
    }
    return undefined;
  }

  private consultarArbolPublico(): void {
  if (this.modoInterno || !this.enlaceAutorizado || this.cargandoArbol) return;

  this.cargandoArbol = true;
  this.errorArbol = '';
  const version = ++this.consultaArbolVersion;

  this.seguimientoProspectoService.consultarArbol()
    .pipe(finalize(() => { if (this.consultaArbolVersion === version) this.cargandoArbol = false; }))
    .subscribe({
      next: respuesta => {
        if (this.consultaArbolVersion !== version) return;
        const datos = respuesta as {
          success?: boolean;
          nodes?: ArbolNodoApi[];
        };

        if (datos.success !== true || !Array.isArray(datos.nodes)) {
          this.errorArbol =
            'No fue posible obtener el árbol autorizado del comercio.';
          return;
        }

        const arbol = this.nodosDesdeArbol(datos.nodes);

        if (!arbol.length) {
          this.errorArbol =
            'No se encontraron nodos autorizados para este comercio.';
          return;
        }

        this.arbol = arbol;
        this.arbolRealCargado = true;
        this.nodoRaizPublico = arbol[0].id;
        this.reanudarEtapasPublicas = true;
        this.documentosProspecto = [];
        this.consultaDocumentosVersion++;
        this.cargandoDocumentos = false;

        const primerNodo = this.buscarNodo(arbol, this.nodoSeleccionado)
          || this.buscarPrimerNodoAccesos(arbol) || arbol[0];
        // Las referencias son opacas: nunca trasladar datos a una identidad renovada.
        this.nodeReadsCancelled.next();
        this.consultaCuentaVersion++;
        this.permisosPublicosNodo = '';
        this.liquidacionPermitidaPublica = false;
        this.accesosPermitidosPublicos = false;
        for (const ref of Object.keys(this.liquidacionPorNodo)) {
          if (!this.buscarNodo(arbol, ref)) delete this.liquidacionPorNodo[ref];
        }
        for (const ref of Object.keys(this.accesosPorNodo)) {
          if (!this.buscarNodo(arbol, ref)) delete this.accesosPorNodo[ref];
        }
        for (const ref of this.accesosCompletadosPorNodo) {
          if (!this.buscarNodo(arbol, ref)) this.accesosCompletadosPorNodo.delete(ref);
        }
        if (this.nodoSeleccionado !== primerNodo.id) {
          this.accesosForm.reset();
          for (const prefijo of Object.keys(this.correosVerificados)) {
            delete this.correosVerificados[prefijo];
          }
        }
        this.nodoSeleccionado = primerNodo.id;

        // Aún falta consultar el estado de liquidación
        // del nodo autorizado.
        this.liquidacionConsultada = false;
        this.liquidacionExistente = false;
        this.liquidacionRegistrada = false;

       this.errorLiquidacion = '';
       this.actualizarValidadoresAccesos();
       this.consultarCuentaNodoPublico();
       this.consultarDocumentos();
      },
      error: error => {
        if (this.consultaArbolVersion !== version) return;
        this.manejarErrorAutorizacionPublica(error);
        this.errorArbol =
          'No fue posible consultar el árbol autorizado del comercio.';
      }
    });
}
  private consultarArbolReal(sirioIdConsultado: string): void {
    if (!this.modoInterno) { this.consultarArbolPublico(); return; }
    const nodeID = this.valorTexto(this.cuentaComercio?.['nodeID'])
      || this.valorTexto(this.cuentaComercio?.['nodeId'])
      || this.valorTexto(this.prospecto?.['nodeID'])
      || this.valorTexto(this.prospecto?.['nodeId'])
      || this.valorTexto(this.cuentaComercio?.['id'])
      || this.valorTexto(this.cuentaComercio?.['idTerminal'])
      || this.valorTexto(this.prospecto?.['idTerminal'])
      || this.prospectId;
    if (!nodeID) return;

    const cuentaInicial = this.estadoLiquidacionActual();
    this.cargandoArbol = true;
    this.errorArbol = '';
    (this.link && !this.modoInterno
  ? this.seguimientoProspectoService.consultarArbol()
  : this.arbolNodosService.obtenerArbol(nodeID, this.obtenerBearerConsulta())
).pipe(
      finalize(() => this.cargandoArbol = false)
    ).subscribe({
      next: respuesta => {
        const arbol = this.nodosDesdeArbol(respuesta);
        if (!arbol.length) return;
        const aplanar = (nodos: NodoProspecto[]): NodoProspecto[] =>
          nodos.flatMap(nodo => [nodo, ...aplanar(nodo.hijos ?? [])]);
        const nodoConsultado = aplanar(arbol).find(nodo => nodo.idSirio === sirioIdConsultado);
        // Asociar la consulta inicial al ID real del árbol evita consultar al padre dos veces.
        // Nunca reutilizar esa cuenta para un nodo con otro idSirio.
        if (nodoConsultado && [3, 4, 5].includes(nodoConsultado.levelType ?? 0)) {
          this.liquidacionPorNodo[nodoConsultado.id] = cuentaInicial;
        }
        this.arbol = arbol;
        this.arbolRealCargado = true;
        this.nodoSeleccionado = '';
        const primerNivelAccesos = this.buscarPrimerNodoAccesos(this.arbol) || this.arbol[0];
        this.seleccionarNodo(primerNivelAccesos.id);
      },
      error: (error: unknown) => {
        const respuesta = error as { error?: { error?: { message?: string }; message?: string } };
        this.errorArbol = respuesta.error?.error?.message
          || respuesta.error?.message
          || 'No fue posible consultar el árbol del comercio.';
      }
    });
  }

  private nodosDesdeArbol(respuesta: unknown): NodoProspecto[] {
    const nodos = this.listaNodosArbol(respuesta);
    if (nodos.some(nodo => nodo.depth !== undefined)) return this.arbolPlanoPorProfundidad(nodos);
    return nodos.map((nodo, index) => this.nodoDesdeApi(nodo, index)).filter((nodo): nodo is NodoProspecto => !!nodo);
  }

  private nodoDesdeApi(nodo: ArbolNodoApi, index = 0): NodoProspecto | null {
    if (!nodo || typeof nodo !== 'object') return null;
    const id = this.valorNodo(nodo, [
  'ref',
  'nodeID',
  'nodeId',
  'idNode',
  'id',
  'contextID',
  'entityID',
  'terminalID',
  'terminalUserID'
]) || `nodo-${index + 1}`;const hijos = this.hijosNodosArbol(nodo).map((hijo, i) => this.nodoDesdeApi(hijo, i)).filter((hijo): hijo is NodoProspecto => !!hijo);

return {
  id,
  nombre: this.valorNodo(nodo, ['name', 'nodeName', 'contextDescription', 'nameCommerce', 'businessName', 'tuName', 'description']) || id,
  nivel: this.nivelNodoDesdeApi(nodo),
  levelType: this.numeroNodo(nodo, ['levelType', 'idAffiliationLevel', 'idAffilationLevel']),
  status: this.numeroNodo(nodo, ['status', 'idStatus']),
  idSirio: this.valorNodo(nodo, ['idSirio', 'sirioId', 'entitySonID']),
  nodeID: id,
  commerceGuid: this.valorNodo(nodo, ['commerceGuid', 'guid', 'commerceID']),
  hijos: hijos.length ? hijos : undefined
};
  }

  private arbolPlanoPorProfundidad(nodosApi: ArbolNodoApi[]): NodoProspecto[] {
    const raiz: NodoProspecto[] = [];
    const pila: NodoProspecto[] = [];
    nodosApi.forEach((nodoApi, index) => {
      const nodo = this.nodoDesdeApi(nodoApi, index);
      if (!nodo) return;
      const profundidad = Math.max(0, this.numeroNodo(nodoApi, ['depth']));
      const padre = profundidad > 0 ? pila[profundidad - 1] : undefined;
      if (padre) padre.hijos = [...(padre.hijos ?? []), nodo];
      else raiz.push(nodo);
      pila[profundidad] = nodo;
      pila.length = profundidad + 1;
    });
    return raiz;
  }

  private listaNodosArbol(valor: unknown): ArbolNodoApi[] {
    if (Array.isArray(valor)) return valor.filter(this.esNodoArbolApi);
    if (!valor || typeof valor !== 'object') return [];
    const data = valor as ArbolNodoApi;
    for (const llave of ['children', 'childs', 'nodes', 'tree', 'items', 'content']) {
      const hijos = data[llave];
      if (Array.isArray(hijos)) return hijos.filter(this.esNodoArbolApi);
    }
    if (Array.isArray(data.data)) return data.data.filter(this.esNodoArbolApi);
    if (data.data && typeof data.data === 'object') return this.listaNodosArbol(data.data);
    return this.esNodoArbolApi(data) ? [data] : [];
  }

  private hijosNodosArbol(nodo: ArbolNodoApi): ArbolNodoApi[] {
    for (const llave of ['children', 'childs', 'nodes', 'tree', 'items', 'content']) {
      const hijos = nodo[llave];
      if (Array.isArray(hijos)) return hijos.filter(this.esNodoArbolApi);
    }
    if (Array.isArray(nodo.data)) return nodo.data.filter(this.esNodoArbolApi);
    return [];
  }

  private esNodoArbolApi(valor: unknown): valor is ArbolNodoApi {
    return !!valor && typeof valor === 'object';
  }

  private valorNodo(nodo: ArbolNodoApi, llaves: string[]): string {
    for (const llave of llaves) {
      const valor = nodo[llave];
      if (valor !== undefined && valor !== null && String(valor).trim()) return String(valor).trim();
    }
    return '';
  }

  private numeroNodo(nodo: ArbolNodoApi, llaves: string[]): number {
    const valor = Number(this.valorNodo(nodo, llaves));
    return Number.isFinite(valor) ? valor : 0;
  }

  private nivelNodoDesdeApi(nodo: ArbolNodoApi): NodoProspecto['nivel'] {
    const levelType = this.numeroNodo(nodo, ['levelType', 'idAffiliationLevel', 'idAffilationLevel']);
    if (levelType === 3) return 'sub-afiliado';
    if (levelType === 4) return 'entidad';
    if (levelType === 5) return 'sucursal';
    if (levelType === 6) return 'caja';
    const nivel = this.normalizar(this.valorNodo(nodo, ['idAffiliationLevel', 'idAffilationLevel', 'level', 'type', 'nodeType']));
    if (nivel.includes('SUB')) return 'sub-afiliado';
    if (nivel.includes('ENTIDAD') || nivel.includes('ENTITY')) return 'entidad';
    if (nivel.includes('SUCURSAL') || nivel.includes('TERMINAL')) return 'sucursal';
    if (nivel.includes('CAJA') || nivel.includes('USER')) return 'caja';
    return 'sucursal';
  }

  private buscarPrimerNodoAccesos(nodos: NodoProspecto[]): NodoProspecto | undefined {
    for (const nodo of nodos) {
      const nivel = this.normalizar(nodo.nivel);
      if (!nivel.includes('CAJA') && !nivel.includes('TERMINAL')
        && (nivel.includes('SUB AFILIADO') || nivel.includes('ENTIDAD') || nivel.includes('SUCURSAL') || nodo.hijos?.length)) return nodo;
      const hijo = this.buscarPrimerNodoAccesos(nodo.hijos ?? []);
      if (hijo) return hijo;
    }
    return undefined;
  }

  private codigoCatalogo(valor: unknown): number | null {
    if (valor === null || valor === undefined || String(valor).trim() === '') return null;
    const codigo = Number(valor);
    return Number.isFinite(codigo) ? codigo : null;
  }

  private actualizarValidadoresAccesos(): void {
    if (this.validarCuentasFacTkt) this.accesosForm.addValidators(correosAccesoDuplicadosValidator);
    else this.accesosForm.removeValidators(correosAccesoDuplicadosValidator);
    if (!this.nodoRequiereAccesos) {
      Object.keys(this.accesosForm.controls).forEach(key => {
        const control = this.accesosForm.get(key);
        control?.clearValidators();
        control?.updateValueAndValidity({ emitEvent: false });
      });
      this.accesosForm.updateValueAndValidity({ emitEvent: false });
      return;
    }
    const activos = new Set(this.usuariosAcceso.map(usuario => usuario.prefijo as PrefijoAcceso));
    const campos = ['Nombre', 'Paterno', 'Materno', 'Correo', 'ConfirmarCorreo', 'Telefono'] as const;
    const prefijos: PrefijoAcceso[] = ['admin', 'fac', 'tkt', 'controlador', 'supervisor'];

    prefijos.forEach(prefijo => {
      campos.forEach(campo => {
        const control = this.accesosForm.get(`${prefijo}${campo}`);
        if (!control) return;

        if (!activos.has(prefijo)) {
          control.clearValidators();
          if (campo === 'Correo' || campo === 'ConfirmarCorreo') control.setValidators([Validators.email]);
        } else if (campo === 'Correo' || campo === 'ConfirmarCorreo') {
          control.setValidators([Validators.required, Validators.email]);
        } else if (campo === 'Telefono') {
          control.setValidators([Validators.required, Validators.pattern(/^\d{10}$/)]);
        } else {
          control.setValidators([Validators.required, Validators.pattern(/\S/)]);
        }
        control.updateValueAndValidity({ emitEvent: false });
      });
    });

    for (const usuario of this.usuariosAcceso) {
      if (this.perfilesEnviadosPorNodo[this.nodoSeleccionado]?.includes(this.perfilAcceso(usuario.prefijo))) this.bloquearAccesoEnviado(usuario.prefijo);
    }
    this.asegurarUsuarioActivo();
    this.accesosForm.updateValueAndValidity({ emitEvent: false });
  }

  private asegurarUsuarioActivo(): void {
    const usuarios = this.usuariosAcceso.map(usuario => usuario.prefijo);
    if (!usuarios.includes(this.usuarioActivo)) this.usuarioActivo = usuarios[0] || 'admin';
  }

  private guardarAccesosNodoActual(): void {
    if (!this.nodoSeleccionado || !this.nodoRequiereAccesos) return;
    this.accesosPorNodo[this.nodoSeleccionado] = this.accesosForm.getRawValue();
  }

  private normalizar(valor: string): string {
    return valor.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/[-_]+/g, ' ');
  }

  private valorTexto(valor: unknown): string {
    if (typeof valor === 'string') return valor.trim();
    if (typeof valor === 'number' && Number.isFinite(valor)) return String(valor);
    return '';
  }
}
