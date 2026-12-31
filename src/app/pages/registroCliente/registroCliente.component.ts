import { ProgresoRevisionMD } from '../../services/consulta-comercios.service';
import { DOCUMENTOS_ADICIONALES, documentoAdicional, archivoAdicionalValido } from '../../shared/utils/documentos-adicionales';
import { SessionRefreshService } from '../../services/session-refresh.service';
import { AuthService } from '../../services/auth.service';
import { ConsultaComerciosService, ComercioContexto } from '../../services/consulta-comercios.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DestroyRef } from '@angular/core';
import { MerchantUpdateDataService } from '../../services/merchant-update-data.service';
import { crearMerchantUpdatePayload } from './utils/merchant-update-payload';
import { PreregistroDocumentosService } from '../../services/preregistro-documentos.service';
import { RegistroProspectoClienteComponent } from '../registroProspectoCliente/registroProspectoCliente.component';
import { ProcessingOverlayComponent } from '../../shared/components/processing-overlay/processing-overlay.component';
import { CommonModule } from '@angular/common';
import { Component, ViewChild, inject } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators
} from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { Subscription, Observable, Subject, tap, take, shareReplay, throwError, defer, EMPTY, catchError, finalize, forkJoin, map, of, switchMap } from 'rxjs';
import { UsuarioAccesoConfig } from '../preRegistro/components/accesos/step-accesos.component';
import { StepComercioComponent } from '../preRegistro/components/comercio/step-comercio.component';
import { StepDatosComponent } from '../preRegistro/components/datos-generales/step-datos.component';
import { DatosGeneralesAdminComponent } from './components/datos-generales-admin/datos-generales-admin.component';
import { StepDocumentosComponent } from '../preRegistro/components/documentos/step-documentos.component';
import { DocumentoRequerido } from '../preRegistro/models/preregistro.models';
import { SipreladResultado, SipreladService } from '../../services/siprelad.service';
import {
  DocumentoProspectoApi,
  DocumentosProspectoResponse,
  DocumentosProspectoService,
  EstatusDocumentoProspecto
} from '../../services/documentos-prospecto.service';
import { CuentaComercioService } from '../../services/cuenta-comercio.service';
import { Actividad, ActividadesService } from '../../services/actividades.service';
import { CodigoPostalLocalizacion, LocalidadesService } from '../../services/localidades.service';
import { GiroComercial, PreRegistroService } from '../../services/preregistro.service';
import { ArbolNodoApi, ArbolNodosService } from '../../services/arbol-nodos.service';
import { ActivarProspectoService } from '../../services/activar-prospecto.service';

type NivelNodo = 'sub-afiliado' | 'referenciador' | 'entidad' | 'sucursal' | 'caja';
type DomicilioInterno = 'DF' | 'DC' | 'REP';
const GEOGRAFIA_DOMICILIOS = {
  DF: { cp: 'codigoPostal', colonia: 'colonia', localidad: 'localidad', municipio: 'municipio', estado: 'entidadFederativa', id: 'locationID' },
  DC: { cp: 'codigoPostalComercial', colonia: 'coloniaComercial', localidad: 'localidadComercial', municipio: 'municipioComercial', estado: 'entidadFederativaComercial', id: 'locationIDComercial' },
  REP: { cp: 'codigoPostalRepresentante', colonia: 'coloniaRepresentante', municipio: 'municipioRepresentante', estado: 'estadoRepresentante', id: 'locationIDRepresentante' }
} as const;
type ModoReserva = 'NINGUNO' | 'MANUAL' | 'TRANSACCIONAL' | 'AUTOMÁTICO' | 'COMPLETO';
type TipoPersonaBeneficiario = 'fisica' | 'moral';
type PrefijoAccesoRegistro = 'admin' | 'fac' | 'tkt' | 'controlador' | 'supervisor';

interface NodoRegistro {
  id: string;
  nombre: string;
  nivel: NivelNodo;
  idSirio?: string;
  levelType?: number;
  status?: number;
  commerceID?: string;
  commerceGuid?: string;
  pldID?: string;
  hijos?: NodoRegistro[];
}

interface SeccionRegistro {
  id: 'comercio' | 'datos' | 'accesos' | 'liquidacion' | 'documentos';
  titulo: string;
  descripcion: string;
  icono: string;
}

@Component({
  selector: 'app-registro-cliente',
  standalone: true,
  imports: [
    RegistroProspectoClienteComponent,
    ProcessingOverlayComponent,
    CommonModule,
    ReactiveFormsModule,
    RouterModule,
    StepComercioComponent,
    StepDatosComponent,
    DatosGeneralesAdminComponent,
    StepDocumentosComponent
  ],
  templateUrl: './registroCliente.component.html',
  styleUrls: ['./registroCliente.component.css']
})
export class RegistroClienteComponent {
  @ViewChild(RegistroProspectoClienteComponent) registroFinal?: RegistroProspectoClienteComponent;

  seleccionarNodoFinal(id: string): void {
    const nodo = this.buscarNodo(this.arbol, id);
    if (nodo) this.seleccionarNodo(nodo);
  }

  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sipreladService = inject(SipreladService);
  private readonly documentosProspectoService = inject(DocumentosProspectoService);
  private readonly cuentaComercioService = inject(CuentaComercioService);
  private readonly actividadesService = inject(ActividadesService);
  private readonly localidadesService = inject(LocalidadesService);
  private readonly preregistroDocumentosService = inject(PreregistroDocumentosService);
  subiendoDocumento = false;
  mensajeCargaDocumento = '';

  private readonly merchantUpdateDataService = inject(MerchantUpdateDataService);
  private cuentaNodoActual: Record<string, unknown> | null = null;
  private datosAntesEdicion: Record<string, unknown> = {};
  editandoDatosNodo = false;
  guardandoDatosNodo = false;
  mensajeActualizacionDatos = '';
  private cambiosNoConfirmados: Record<string, unknown> | null = null;
  get hayCambiosNoConfirmados(): boolean { return this.cambiosNoConfirmados !== null; }

  recuperarCambiosNoConfirmados(): void {
    if (!this.puedeEditarDatosNodo || this.guardandoDatosNodo || !this.cambiosNoConfirmados) return;
    if (!this.editandoDatosNodo) this.editarDatosNodo();
    const cambios = Object.fromEntries(Object.entries(this.cambiosNoConfirmados)
      .filter(([campo]) => this.camposEdicionBff.includes(campo)));
    this.datosForm.patchValue(cambios, { emitEvent: false });
    this.datosForm.markAsDirty();
    this.mensajeActualizacionDatos = 'Captura recuperada para revisión. No está confirmada como guardada; pulsa Actualizar datos para enviarla.';
  }

  volverAConsultarGuardado(): void {
    if (!this.puedeVerRevisionDocumental || this.cargandoCuentaComercio || this.guardandoDatosNodo || !this.cambiosNoConfirmados) return;
    this.consultarCuentaNodoBff(this.cambiosNoConfirmados);
  }

   camposEdicionBff: string[] = [];
  private edicionAutorizadaBff = false;
  private mantenimientoRefBff: string | null = null;
  private cargaMantenimientoBff = false;
  get mantenimientoActivoBff(): boolean {
    return this.modoContextoBff && [10, 11, 12, 13].includes(Number(this.sesionPortal.getSessionValue('idPerfil')))
      && !!this.nodoSeleccionado && this.mantenimientoRefBff === this.nodoSeleccionado;
  }
  get esPerfil13(): boolean {
  return Number(this.sesionPortal.getSessionValue('idPerfil')) === 13;
}

get origenConsultaComercios(): boolean {
  return this.route.snapshot.queryParamMap.get('origen') !== 'dashboard';
}

get perfilSoloConsulta(): boolean {
  const perfil = Number(this.sesionPortal.getSessionValue('idPerfil'));

  return perfil === 13 ||
    ([11, 12].includes(perfil) && (this.origenConsultaComercios || this.contextoBff?.capabilities?.['readOnlyInformation'] === true));
}

get mantenimientoSoloConsultaBff(): boolean {
  return this.perfilSoloConsulta ||
    (this.mantenimientoActivoBff &&
      Number(this.sesionPortal.getSessionValue('idPerfil')) !== 10);
}

get ocultarObservacionesInternas(): boolean {
  return this.esPerfil12 || this.mantenimientoSoloConsultaBff;
}
  get mostrarEditarDatosNodo(): boolean {
    if (this.mantenimientoSoloConsultaBff) return false;
    if (this.esPerfil12 || this.esPerfilConsulta11) return false;
    return this.modoContextoBff ? this.puedeVerRevisionDocumental : this.puedeEditarDatosNodo;
  }

  get motivoEdicionNoDisponibleBff(): string {
    if (!this.modoContextoBff || this.puedeEditarDatosNodo) return '';
    if (this.cargandoCuentaComercio) return 'Cargando información del nodo.';
    if (this.errorCuentaComercio) return this.errorCuentaComercio;
    if (!this.cuentaNodoActual) return 'No hay información disponible del nodo para editar.';
    return this.codigoEdicionBff || 'El BFF no ha autorizado el guardado de este nodo.';
  }
get esPerfilConsulta11(): boolean {
  return this.sesionPortal.hasValidSession()
    && Number(this.sesionPortal.getSessionValue('idPerfil')) === 11;
}
  get esPerfil12(): boolean { return Number(this.sesionPortal.getSessionValue('idPerfil')) === 12; }
  get catalogoSoloConsultaPerfil10(): boolean { return this.modoContextoBff && Number(this.sesionPortal.getSessionValue('idPerfil')) === 10; }
  private permisosPerfil12: { nodo: string; upload: boolean; notes: boolean; date: boolean } | null = null;
  
  
  private get perfil12En33(): boolean {
    if (this.mantenimientoSoloConsultaBff) return false;
    return this.esPerfil12 && this.puedeVerRevisionDocumental && this.actaNodo === this.claveActa
      && this.permisosPerfil12?.nodo === this.claveActa && this.actaStatus === 33
      && this.documentosBffConsultados && !this.cargandoDocumentosProspecto && !this.errorDocumentosProspecto;
  }

private get perfil12En19(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  return this.esPerfil12
    && this.puedeVerRevisionDocumental
    && this.actaNodo === this.claveActa
    && this.permisosPerfil12?.nodo === this.claveActa
    && this.actaStatus === 19
    && this.documentosBffConsultados
    && !this.cargandoDocumentosProspecto
    && !this.errorDocumentosProspecto;
}



  get puedeComentarPerfil12(): boolean {
  return false;
}
get puedeEditarDatosNodo(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  if (this.esPerfil12) return false;
  if (this.esPerfilConsulta11) return false;

  if (this.modoContextoBff) {
    return this.puedeVerRevisionDocumental && this.edicionAutorizadaBff
      && !!this.cuentaNodoActual
      && !this.cargandoCuentaComercio
      && !this.errorCuentaComercio;
  }

  return this.esMesaDigitalSesion
    && !!this.nodeIDEdicion
    && !!this.cuentaNodoActual
    && !this.cargandoCuentaComercio
    && !this.errorCuentaComercio
    && !!this.valorCuenta(this.cuentaNodoActual, ['commerceGuid', 'guid', 'commerceID']);
}

  editarDatosNodo(): void {
    if (!this.puedeEditarDatosNodo || this.guardandoDatosNodo) return;
    this.datosAntesEdicion = structuredClone(this.datosForm.getRawValue());
    this.editandoDatosNodo = true;
    this.mensajeActualizacionDatos = '';
    this.datosForm.enable({ emitEvent: false });
    if (this.modoContextoBff) {
      for (const [name, control] of Object.entries(this.datosForm.controls)) {
        if (!this.camposEdicionBff.includes(name)) control.disable({ emitEvent: false });
      }
    }
    this.datosForm.markAsPristine();
  }

  cancelarEdicionDatosNodo(): void {
    if (this.guardandoDatosNodo) return;
    this.limpiarBusquedasPostales();
    this.datosForm.patchValue(this.datosAntesEdicion, { emitEvent: false });
    this.editandoDatosNodo = false;
    this.datosForm.markAsPristine();
    if (this.modoContextoBff) {
      this.datosForm.disable({ emitEvent: false });
      this.mensajeActualizacionDatos = '';
      return;
    }
    this.actualizarModoEdicionNodo(this.nodoSeleccionado);
    this.mensajeActualizacionDatos = '';
    this.editarDatosNodo();
  }

  guardarDatosNodo(): void {
    if (this.modoContextoBff) { this.guardarDatosNodoBff(); return; }
    if (!this.editandoDatosNodo || !this.puedeEditarDatosNodo || this.guardandoDatosNodo || !this.cuentaNodoActual) return;
    const datos = this.datosForm.getRawValue();
    const modificados = Object.entries(datos).filter(([campo, valor]) => valor !== this.datosAntesEdicion[campo]);
    if (!modificados.length) { this.mensajeActualizacionDatos = 'No hay cambios para guardar.'; return; }
    const invalidos = modificados.filter(([campo]) => this.datosForm.get(campo)?.invalid);
    if (invalidos.length) {
      invalidos.forEach(([campo]) => this.datosForm.get(campo)?.markAsTouched());
      this.mensajeActualizacionDatos = 'Revisa los campos modificados antes de guardar.';
      return;
    }
    let payload;
    try {
      payload = crearMerchantUpdatePayload(this.cuentaNodoActual, this.datosAntesEdicion, datos);
    } catch (error) {
      this.mensajeActualizacionDatos = error instanceof Error ? error.message : 'Revisa los datos del comercio.';
      return;
    }
    const nodo = this.nodoSeleccionado;
    this.guardandoDatosNodo = true;
    this.mensajeActualizacionDatos = '';
    this.merchantUpdateDataService.actualizar(payload).pipe(
      finalize(() => this.guardandoDatosNodo = false)
    ).subscribe({
      next: () => {
        if (nodo !== this.nodoSeleccionado) return;
        this.cuentaNodoActual = { ...this.cuentaNodoActual, ...payload };
        this.actualizarIdentificadoresDesdeCuenta(this.cuentaNodoActual);
        const nodoArbol = this.buscarNodo(this.arbol, nodo);
        if (nodoArbol && datos.nombreComercial) nodoArbol.nombre = datos.nombreComercial;
        this.contextoSeleccionado = { ...this.contextoSeleccionado, nombreComercial: datos.nombreComercial, rfc: datos.rfc };
        this.datosPorNodo[nodo] = datos;
        this.datosAntesEdicion = structuredClone(datos);
        this.editandoDatosNodo = true;
        this.datosForm.markAsPristine();
        this.actualizarModoEdicionNodo(nodo);
        this.mensajeActualizacionDatos = 'Datos actualizados correctamente.';
        this.mostrarModalRegistro('success', 'Actualización exitosa', 'Se actualizó de forma correcta.');
      },
      error: error => {
        if (nodo !== this.nodoSeleccionado) return;
        this.mensajeActualizacionDatos = error instanceof Error ? error.message : 'No fue posible actualizar los datos. Intenta nuevamente.';
      },
    });
  }

  private guardarDatosNodoBff(): void {
    if (this.esperarContextoBff(() => this.guardarDatosNodoBff())) return;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado;
    if (!ref || !this.editandoDatosNodo || !this.puedeEditarDatosNodo || this.guardandoDatosNodo) return;
    const actuales = this.datosForm.getRawValue();
    const cambios = Object.fromEntries(Object.entries(actuales).filter(([campo, valor]) =>
      this.camposEdicionBff.includes(campo) && valor !== this.datosAntesEdicion[campo]));
    for (const tipo of ['DF', 'DC', 'REP'] as const) {
      const geo = GEOGRAFIA_DOMICILIOS[tipo];
      const campos = Object.values(geo);
      const modificada = campos.some(campo => actuales[campo] !== this.datosAntesEdicion[campo]);
      if (!modificada && !this.postalEditado(tipo)) continue;
      const matches = this.localidadesDomicilio(tipo).filter(row => this.idLocalidad(row) === actuales[geo.id]);
      const localidad = matches.length === 1 ? matches[0] : null;
      if (this.postalCargando(tipo) || this.datosForm.get(geo.cp)?.invalid || !localidad
        || !/^\d{5}$/.test(actuales[geo.cp]) || !campos.every(campo => typeof actuales[campo] === 'string')
        || !this.coincideGeografia(tipo, actuales, localidad)
        || !campos.every(campo => this.camposEdicionBff.includes(campo))) {
        this.datosForm.get(geo.cp)?.markAsTouched();
        const nombre = tipo === 'DF' ? 'fiscal' : tipo === 'DC' ? 'comercial' : 'del representante legal';
        this.mensajeActualizacionDatos = `Consulta un código postal válido y selecciona su colonia para el domicilio ${nombre}. El domicilio debe estar autorizado para edición.`;
        return;
      }
      // El BFF valida cada selección geográfica como un conjunto indivisible.
      if (modificada) for (const campo of campos) cambios[campo] = actuales[campo];
    }
    if (!Object.keys(cambios).length) { this.mensajeActualizacionDatos = 'No hay cambios para guardar.'; return; }
    const invalidos = Object.keys(cambios).filter(campo => this.datosForm.get(campo)?.invalid);
    if (invalidos.length) {
      invalidos.forEach(campo => this.datosForm.get(campo)?.markAsTouched());
      this.mensajeActualizacionDatos = 'Revisa los campos modificados antes de guardar.';
      return;
    }
    const consulta = this.consultaCuentaActual;
    const vigente = () => ref === this.contextoBff?.commerce.ref && nodeRef === this.nodoSeleccionado && consulta === this.consultaCuentaActual;
    this.guardandoDatosNodo = true;
    this.mensajeActualizacionDatos = '';
    this.operacionContextoBff(() => this.contextoService.actualizarInformacionNodo(ref, nodeRef, cambios)).pipe(
      takeUntilDestroyed(this.destroyRef), finalize(() => { if (vigente()) this.guardandoDatosNodo = false; })
    ).subscribe({
      next: response => {
        if (!vigente()) return;
        this.guardandoDatosNodo = false;
        if (response?.success !== true) { this.mensajeActualizacionDatos = 'La actualización no fue confirmada.'; return; }
        this.editandoDatosNodo = false;
        this.datosForm.disable({ emitEvent: false });
        this.mensajeActualizacionDatos = 'Verificando los datos guardados…';
        this.consultarCuentaNodoBff(cambios);
      },
      error: error => {
        if (!vigente()) return;
        this.codigoEdicionBff = this.codigoBffSeguro(error.error?.code);
        if ([401, 403, 409, 422].includes(error.status)) {
          this.edicionAutorizadaBff = false;
          this.editandoDatosNodo = false;
          this.datosForm.disable({ emitEvent: false });
        }
        const erroresDomicilio: Record<string, string> = {
          COMERCIOS_WRITE_INVALID_ADDRESS: 'Revisa el código postal de cinco dígitos y selecciona una colonia válida para completar el domicilio.',
          COMERCIOS_WRITE_LOCATION_MISMATCH: 'El domicilio no coincide con la colonia del código postal. Consulta nuevamente el código postal y selecciona la colonia.',
          COMERCIOS_WRITE_LOCATION_UNAVAILABLE: 'No fue posible validar el domicilio porque el catálogo no está disponible. Intenta guardar nuevamente.',
        };
        this.mensajeActualizacionDatos = erroresDomicilio[this.codigoEdicionBff] || 'No fue posible actualizar los datos. Intenta nuevamente.';
      }
    });
  }

  private readonly preRegistroService = inject(PreRegistroService);
  private readonly arbolNodosService = inject(ArbolNodosService);
  private readonly activarProspectoService = inject(ActivarProspectoService);
  private readonly comerciosLocalesKey = 'kashpay.consulta_comercios.local.v1';
  private readonly registroLocalKey = 'kashpay.registro_cliente.local.v1';
  private readonly ocultarArbolRegistroTemporal = false;
  private readonly mostrarSoloPasosTresCincoRegistroTemporal = false;

  pasoActual = 1;
  seccionAbierta: SeccionRegistro['id'] | null = 'comercio';
  pasosCompletados = new Set<string>();
  nodoSeleccionado = 'entidad-1-sucursal-1-caja-3';
  nodosColapsados = new Set<string>();
  tipoPersonaBeneficiario: TipoPersonaBeneficiario = 'fisica';
  datosBeneficiarioIgualComercio = false;
  modoReservaActual: ModoReserva = 'NINGUNO';
  archivosInvalidos = false;
  accesosRegistrados = false;
  cuentasAccesoPlataforma: {
  profileDescription: string;
  statusDescription: string;
  email: string;
}[] = [];
  accesosDisponiblesBff: boolean | null = null;
  private readonly sesionPortal = inject(AuthService);
  get puedeVerRevisionDocumental(): boolean {
    const role = this.sesionPortal.getUserData()?.idRol;
    return this.modoContextoBff ? !this.renovandoContextoBff && !this.contextoIrrecuperable && this.sesionPortal.hasValidSession()
     && (
  role === 2 ||
  role === '2' ||
  this.esPerfil12 ||
  this.esPerfilConsulta11 ||
  this.esPerfil13
) : this.esMesaDigitalSesion;
    }

   private todosNodosEnEstatus19(nodos: NodoRegistro[]): boolean {
  return nodos.length > 0 && nodos.every(nodo =>
    nodo.status === 19 &&
    (!nodo.hijos?.length || this.todosNodosEnEstatus19(nodo.hijos))
  );
}

get puedeEnviarCredenciales(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  if (this.mantenimientoActivoBff) return false;
  if (this.esPerfil12) return false;
  if (this.esPerfilConsulta11) return false;

  if (!this.modoContextoBff || !this.puedeVerRevisionDocumental ||
      this.enviandoCredenciales || this.credencialesEnviadas) return false;

  const raiz = this.arbolServicio[0];

  if (!raiz || raiz.id !== this.nodoSeleccionado ||
      this.cargandoCuentaComercio || this.cargandoDocumentosProspecto ||
      this.cargandoArbol || this.errorCuentaComercio ||
      this.errorDocumentosProspecto) return false;

  // Todos los nodos deben estar en PENDIENTE AUTORIZACIÓN CORE.
  if (!this.todosNodosEnEstatus19(this.arbolServicio)) return false;
  if (this.documentosProspecto.length && !this.documentosNodoValidados(this.nodoSeleccionado)) return false;

  return this.credencialesElegiblesBff && this.documentosCredencialesAprobadosBff
    && (['comercio', 'datos', 'liquidacion', 'accesos'] as const).every(id => this.pasoTerminado(id));
}

enviarCredenciales(): void {
    if (this.esperarContextoBff(() => this.enviarCredenciales())) return;
  if (!this.puedeEnviarCredenciales) return;

  const ref = this.contextoBff?.commerce.ref;
  if (!ref) return;

  this.enviandoCredenciales = true;
  this.errorCredenciales = '';
  this.mensajeCredenciales = '';

  this.operacionContextoBff(() => this.contextoService.enviarCredencialesComercio(ref)).pipe(
    takeUntilDestroyed(this.destroyRef),
    finalize(() => {
      this.enviandoCredenciales = false;
    })
  ).subscribe({
    next: respuesta => {
      if (respuesta?.success === true && respuesta.sent === true) {
        this.credencialesEnviadas = true;

        this.mostrarModalRegistro(
          'success',
          'Operación exitosa',
          'Credenciales enviadas correctamente.'
        );
        return;
      }

      this.mostrarModalRegistro(
        'error',
        'No fue posible enviar',
        respuesta?.message || 'El servicio no confirmó el envío de credenciales.'
      );
    },
    error: error => {
      const mensaje = typeof error?.error?.message === 'string'
        ? error.error.message
        : 'No fue posible enviar las credenciales.';

      this.mostrarModalRegistro(
        'error',
        'No fue posible enviar',
        mensaje
      );
    }
  });
}

  pldID = '';
  private pldPorNodo: Record<string, string> = {};
  private consultaSipreladActual = 0;
  cargandoSiprelad = false;
  resultadoSiprelad = 'No se encontraron registros relacionados con PLD';
  resultadosSiprelad: SipreladResultado[] = [];
  commerceID = '';
  commerceGuidRaizRegistro = '';
  documentosProspecto: DocumentoProspectoApi[] = [];
  cargandoDocumentosProspecto = false;
  cargandoCuentaComercio = false;
  private consultaCuentaActual = 0;
  private consultaPostalFiscal?: Subscription;
  private codigoPostalFiscalEditado = false;
  private consultaPostalComercial?: Subscription;
  private consultaPostalRepresentante?: Subscription;
  private codigoPostalComercialEditado = false;
  private codigoPostalRepresentanteEditado = false;
  cargandoArbol = false;
  errorCuentaComercio = '';
  descripcionRegimenFiscal = '';
  errorArbol = '';
  localidadesFiscal: CodigoPostalLocalizacion[] = [];
  localidadesComercial: CodigoPostalLocalizacion[] = [];
  localidadesRepresentante: CodigoPostalLocalizacion[] = [];
  cargandoLocalidadesFiscal = false;
  cargandoLocalidadesComercial = false;
  cargandoLocalidadesRepresentante = false;
  guardandoRevisionDocumentos = false;
  enviandoNotificacionMesaDigital = false;
  registrandoCliente = false;
  errorDocumentosProspecto = '';
  private documentosBffConsultados = false;
  get estadoDocumentosBff(): 'idle' | 'loading' | 'error' | 'empty' | 'ready' {
    if (this.cargandoDocumentosProspecto) return 'loading';
    if (this.errorDocumentosProspecto) return 'error';
    if (this.documentosProspecto.length) return 'ready';
    return this.documentosBffConsultados ? 'empty' : 'idle';
  }
  mensajeObservacionesCliente = '';
  private credencialesElegiblesBff = false;
  private documentosCredencialesAprobadosBff = false;
  enviandoCredenciales = false;
  credencialesEnviadas = false;
  mensajeCredenciales = '';
  errorCredenciales = '';
  mensajeRegistroCliente = '';
  botonModalRegistro = 'OK';
  modalRegistro = {
    visible: false,
    tipo: 'success' as 'success' | 'error',
    titulo: '',
    mensaje: ''
  };
  observacionesClienteMesaDigital = '';
  observacionesInternasMesaDigital = '';
  emailNotificacionMesaDigital = '';
  tiposComercio: string[] = [];
  arbolMinimizado = false;
  usuarioAccesoActivo: PrefijoAccesoRegistro = 'admin';
  private comercioPorNodo: Record<string, ReturnType<typeof this.comercioForm.getRawValue>> = {};
  private datosPorNodo: Record<string, ReturnType<typeof this.datosForm.getRawValue>> = {};
  private accesosPorNodo: Record<string, ReturnType<typeof this.accesosForm.getRawValue>> = {};
  private liquidacionPorNodo: Record<string, ReturnType<typeof this.liquidacionForm.getRawValue>> = {};
  private nodosNuevos = new Set<string>();

  comercioSeleccionado = {
    idComercio: '',
    nivel: '',
    nombreComercial: '',
    rfc: '',
    correo: '',
    telefono: ''
  };

  contextoSeleccionado = {
  email: '',
  idComercio: '',
  idSirio: '',
  nivel: '',
  nombreComercial: '',
  rfc: ''
};

  readonly pasos = [
    { numero: 1, titulo: 'Descripción del Comercio' },
    { numero: 2, titulo: 'Datos Generales' },
    { numero: 3, titulo: 'Cuenta de Liquidación' },
    { numero: 4, titulo: 'Accesos a la Plataforma y Terminales TPV' },
    { numero: 5, titulo: 'Documentos del Comercio' }
  ];

  readonly secciones: SeccionRegistro[] = [
    { id: 'comercio', titulo: 'Datos del Comercio', descripcion: 'Información básica y de contacto del comercio', icono: 'fa-store' },
    { id: 'datos', titulo: 'Datos Generales', descripcion: 'Información del representante o contacto principal', icono: 'fa-user' },
    { id: 'liquidacion', titulo: 'Cuenta de Liquidación', descripcion: 'Datos de la cuenta donde se recibirán las liquidaciones', icono: 'fa-building-columns' },
    { id: 'accesos', titulo: 'Accesos a Plataforma y TPV', descripcion: 'Credenciales para acceso a la plataforma y uso del TPV', icono: 'fa-lock' },
    { id: 'documentos', titulo: 'Documentos', descripcion: 'Documentos requeridos del comercio', icono: 'fa-file-lines' }
  ];

  readonly niveles = ['Sub Afiliado', 'Entidad', 'Sucursal', 'Caja', 'Referenciador', 'Comisionista'];
  readonly tiposCuenta = ['CLABE', 'SPEI', 'Tarjeta'];
  readonly tiposPersona = ['Jurídica', 'Natural'];
  readonly departamentos = ['Antioquia', 'Bogotá D.C.', 'Valle del Cauca', 'Atlántico'];
  readonly ciudades = ['Medellín', 'Bogotá', 'Cali', 'Barranquilla'];
  readonly regimenesFiscales = [
    '601 - General de Ley Personas Morales',
    '603 - Personas Morales con Fines no Lucrativos',
    '605 - Sueldos y Salarios e Ingresos Asimilados a Salarios',
    '612 - Personas Físicas con Actividades Empresariales y Profesionales',
    '626 - Régimen Simplificado de Confianza'
  ];
  readonly girosComerciales: string[] = [];
  readonly usuariosAccesoBase: Record<PrefijoAccesoRegistro, UsuarioAccesoConfig> = {
    admin: {
      prefijo: 'admin',
      titulo: 'Usuario Administrador',
      descripcion: 'con acceso a la plataforma y gestión general.',
      icono: 'fa-regular fa-user'
    },
    fac: {
      prefijo: 'fac',
      titulo: 'Usuario Administrador FAC',
      descripcion: 'con permisos para administración de facturación.',
      icono: 'fa-solid fa-file-invoice'
    },
    tkt: {
      prefijo: 'tkt',
      titulo: 'Usuario Administrador TKT',
      descripcion: 'con permisos para administración de tickets.',
      icono: 'fa-solid fa-ticket'
    },
    controlador: {
      prefijo: 'controlador',
      titulo: 'Usuario Controlador de Recursos',
      descripcion: 'para comercios tipo Agrupadora Controladora.',
      icono: 'fa-solid fa-user-gear'
    },
    supervisor: {
      prefijo: 'supervisor',
      titulo: 'Usuario Supervisor de Terminales',
      descripcion: 'para comercios tipo Agrupadora Supervisora.',
      icono: 'fa-solid fa-user-check'
    }
  };

  readonly tiposComercioPorNivel: Record<string, string[]> = {
    'Sub Afiliado': ['Empresa Holding'],
    'Entidad': ['Empresa Grupo', 'Persona Física'],
    'Sucursal': ['Sucursales de Grupo', 'Sucursal Persona Física', 'Sucursales Únicas'],
    'Caja': ['Caja con Tarjeta sólo Fondeo', 'Caja con Tarjeta SPEI', 'Cuenta Entidad', 'Cuenta Terminal', 'Cuenta Terminal Pin Rapido'],
    'Referenciador': [],
    'Comisionista': []
  };

  readonly datosGeneralesPorTipo: Record<string, string[]> = {
    'Empresa Grupo': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Persona Física': ['tipoPersona', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'nombreComercial', 'regimenFiscal', 'giroComercial', 'descripcionGiro', 'mcc', 'rfc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Empresa Holding': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Sucursales de Grupo': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Sucursal Persona Física': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Sucursales Únicas': ['tipoPersona', 'rfc', 'razonSocial', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'nombreComercial', 'regimenFiscal', 'actividad', 'giroComercial', 'descripcionGiro', 'mcc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Caja con Tarjeta sólo Fondeo': [],
    'Caja con Tarjeta SPEI': [],
    'Cuenta Entidad': [],
    'Cuenta Terminal': [],
    'Cuenta Terminal Pin Rapido': [],
    'Referenciador': ['tipoPersona', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'nombreComercial', 'giroComercial', 'descripcionGiro', 'mcc', 'rfc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle'],
    'Comisionista': ['tipoPersona', 'nombre', 'apellidoPaterno', 'apellidoMaterno', 'curp', 'actividad', 'nombreComercial', 'giroComercial', 'descripcionGiro', 'mcc', 'rfc', 'codigoPostal', 'tipoVialidad', 'nombreVialidad', 'numeroExterior', 'numeroInterior', 'colonia', 'localidad', 'municipio', 'entidadFederativa', 'entreCalle', 'yCalle']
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
    { numero: 12, nombre: 'Identificación Oficial del Representante Legal', obligatorio: false },
    { numero: 13, nombre: 'Identificación Oficial de un tercero', obligatorio: false },
    { numero: 14, nombre: 'Carátula de Estado de Cuenta', obligatorio: true },
    { numero: 15, nombre: 'Carta de Pago a Participantes', obligatorio: true },
    ...DOCUMENTOS_ADICIONALES
  ];

  readonly documentosPorTipoComercio: Record<string, Array<Pick<DocumentoRequerido, 'numero' | 'obligatorio'>>> = {
    'Empresa Holding': [{ numero: 1, obligatorio: true }, { numero: 2, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 8, obligatorio: false }, { numero: 9, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }, { numero: 12, obligatorio: false }, { numero: 13, obligatorio: false }],
    'Empresa Grupo': [{ numero: 1, obligatorio: true }, { numero: 2, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 8, obligatorio: false }, { numero: 9, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }, { numero: 12, obligatorio: false }, { numero: 13, obligatorio: false }],
    'Sucursales de Grupo': [{ numero: 1, obligatorio: true }, { numero: 2, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 8, obligatorio: false }, { numero: 9, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }, { numero: 12, obligatorio: false }, { numero: 13, obligatorio: false }],
    'Persona Física': [{ numero: 1, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }],
    'Sucursal Persona Física': [{ numero: 1, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }],
    'Referenciador': [{ numero: 1, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }],
    'Comisionista': [{ numero: 1, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }, { numero: 10, obligatorio: false }, { numero: 11, obligatorio: false }],
    'Sucursales Únicas': [{ numero: 1, obligatorio: true }, { numero: 3, obligatorio: true }, { numero: 4, obligatorio: false }, { numero: 5, obligatorio: false }, { numero: 6, obligatorio: false }, { numero: 7, obligatorio: false }],
    'Caja con Tarjeta sólo Fondeo': [],
    'Caja con Tarjeta SPEI': [],
    'Cuenta Entidad': [],
    'Cuenta Terminal': [],
    'Cuenta Terminal Pin Rapido': []
  };

  readonly comercioForm = this.fb.nonNullable.group({
    nivel: ['', Validators.required],
    tipoComercio: ['', Validators.required],
    afiliacionComisionista: ['']
  });

  readonly datosForm = this.fb.nonNullable.group({
    razonSocial: [''], nombreComercial: [''], rfc: [''], regimenFiscal: [''], giroComercial: [''], descripcionGiro: [''], mcc: [''],
    mismaInfoFiscalEntidad: [false], nombre: [''], apellidoPaterno: [''], apellidoMaterno: [''], curp: [''], actividad: [''], actividadId: [''], giroId: [''],
    tipoPersona: [''], correo: ['', Validators.email], telefono: [''], departamento: [''], ciudad: [''], direccionComercial: [''],
    codigoPostal: [''], tipoVialidad: [''], nombreVialidad: [''], numeroExterior: [''], numeroInterior: [''], colonia: [''], localidad: [''], municipio: [''], entidadFederativa: [''], locationID: [''], entreCalle: [''], yCalle: [''],
    nombreRepresentante: [''], apellidoPaternoRepresentante: [''], apellidoMaternoRepresentante: [''], calleRepresentante: [''], numeroExteriorRepresentante: [''], numeroInteriorRepresentante: [''], codigoPostalRepresentante: [''], coloniaRepresentante: [''], municipioRepresentante: [''], estadoRepresentante: [''], locationIDRepresentante: [''], correoRepresentante: [''], telefonoRepresentante: [''], telefonoAdicionalRepresentante: [''],
    mismoDomicilio: [false], codigoPostalComercial: ['', Validators.required], tipoVialidadComercial: ['', Validators.required], nombreVialidadComercial: ['', Validators.required], numeroExteriorComercial: [''], numeroInteriorComercial: [''], coloniaComercial: ['', Validators.required], localidadComercial: ['', Validators.required], municipioComercial: ['', Validators.required], entidadFederativaComercial: ['', Validators.required], locationIDComercial: [''], entreCalleComercial: [''], yCalleComercial: [''],
    correoComercial: ['', Validators.email], telefonoComercial: [''], telefonoAdicionalComercial: ['']
  });

  readonly accesosForm = this.fb.nonNullable.group({
    modoReserva: ['NINGUNO' as ModoReserva, Validators.required],
    reservaSplit: [''],
    adminNombre: ['', Validators.required], adminPaterno: ['', Validators.required], adminMaterno: ['', Validators.required],
    adminCorreo: ['', [Validators.required, Validators.email]], adminConfirmarCorreo: ['', [Validators.required, Validators.email]], adminTelefono: ['', [Validators.required, Validators.pattern(/^\d{10}$/)]],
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
    digitoVerificador: ['', [Validators.required, Validators.pattern(/^\d{5}$/)]],
    tipoPersonaBeneficiario: ['fisica' as TipoPersonaBeneficiario, Validators.required],
    beneficiarioIgualComercio: [false],
    nombreBeneficiario: ['', Validators.required], apellidoPaternoBeneficiario: ['', Validators.required], apellidoMaternoBeneficiario: ['', Validators.required],
    correoBeneficiario: ['', [Validators.required, Validators.email]], direccionBeneficiario: ['', Validators.required], rfcBeneficiario: ['', Validators.required], actividadBeneficiario: ['', Validators.required], giroBeneficiario: ['', Validators.required],
    tipoCuenta: ['', Validators.required], cuentaClabe: ['', Validators.required], nombreBanco: ['', Validators.required], direccionBanco: ['', Validators.required], telefonoBanco: ['', [Validators.required, Validators.pattern(/^\d{10}$/)]], emailBanco: ['', [Validators.required, Validators.email]]
  });

  entidades = 2;
  referenciadores = 1;
  sucursalesBase = 3;
  cajasBase = 2;
  sucursalesPorEntidad: Record<string, number> = { 'entidad-1': 3, 'entidad-2': 3 };
  cajasPorSucursal: Record<string, number> = {};
  arbolServicio: NodoRegistro[] = [];
  nodeIDEdicion = '';
  documentosProspectoPorNodo: Record<string, DocumentoProspectoApi[]> = {};
  private documentosConfirmadosBffPorNodo: Record<string, Record<string, string>> = {};
  mostrarMesaDigitalProspecto = false;
  pendienteRevisionEdicion = false;
  habilitarMesaDigitalEdicion = false;

  // Registro Cliente only accepts session-bound references from Consulta Comercios.
  readonly modoContextoBff = true;
  private readonly contextoService = inject(ConsultaComerciosService);
  private readonly destroyRef = inject(DestroyRef);
  contextoBff: ComercioContexto | null = null;
  cargandoContexto = false;
  errorContexto = '';
  private consultaArbolBff?: Subscription;
  private consultaCuentaBff?: Subscription;
  private consultaPldBff?: Subscription;
  private consultaDocumentosBff?: Subscription;

  referenciadorDirecto: { name: string; sirioId: string } | null = null;
  private referenciadoresPorNodo: Record<string, unknown> = {};

  private mostrarReferenciadorNodoBff(nodeRef: string): void {
    this.referenciadorDirecto = null;
    const nodo = this.buscarNodo(this.arbolServicio, nodeRef);
    if (!this.modoContextoBff || ![4, 5].includes(Number(nodo?.levelType))) return;
    const referenced = Object.hasOwn(this.referenciadoresPorNodo, nodeRef)
      ? this.referenciadoresPorNodo[nodeRef]
      : nodeRef === this.contextoBff?.commerce.ref ? this.contextoBff.commerce.referenced : null;
    if (!referenced || typeof referenced !== 'object' || Array.isArray(referenced)) return;
    const datos = referenced as Record<string, unknown>;
    const clean = (value: unknown): string => typeof value === 'string' && !/[\u0000-\u001f\u007f]/.test(value) ? value.trim() : '';
    const name = clean(datos['name']), sirioId = clean(datos['sirioId']);
    this.referenciadorDirecto = name || sirioId ? { name, sirioId } : null;
  }

  private limpiarDetalleBff(): void {
    this.referenciadorDirecto = null;
    if (this.esPerfilConsulta11 || this.esPerfil12) {
      this.actaPermitida = false;
      this.actaNodo = '';
      this.actaConsultada = '';
      this.cargandoActa = false;
      this.errorConsultaActa11 = null;
      ++this.solicitudActa;
    }
    this.permisosPerfil12 = null;
    this.subiendoDocumento = false;
    this.mensajeCargaDocumento = '';
    this.cambiosNoConfirmados = null;
    this.registrandoCliente = false;
    this.revisionPermitidaBff = false;
    this.registroPermitidoBff = false;
    this.notificacionPermitidaBff = false;
    this.observacionesInternasCargadasBff = false;
    this.codigoEdicionBff = '';
    this.codigoRevisionBff = '';
    this.codigoNotificacionBff = '';
    this.enviandoNotificacionMesaDigital = false;
    this.guardandoRevisionDocumentos = false;
    this.observacionesClienteMesaDigital = '';
    this.emailNotificacionMesaDigital = '';
    this.mensajeObservacionesCliente = '';
    this.enviandoCredenciales = false;
    this.credencialesEnviadas = false;
    this.credencialesElegiblesBff = false;
    this.documentosCredencialesAprobadosBff = false;
    this.mensajeCredenciales = '';
    this.errorCredenciales = '';
    this.edicionAutorizadaBff = false;
    this.mantenimientoRefBff = null;
    this.cargaMantenimientoBff = false;
    this.camposEdicionBff = [];
    this.guardandoDatosNodo = false;
    this.accesosRegistrados = false;
    this.cuentasAccesoPlataforma = [];
    this.accesosDisponiblesBff = null;
    this.consultaPldBff?.unsubscribe();
    this.consultaDocumentosBff?.unsubscribe();
    this.consultaCuentaBff?.unsubscribe();
    this.limpiarBusquedasPostales();
    ++this.consultaCuentaActual;
    ++this.consultaSipreladActual;
    this.cuentaNodoActual = null;
    this.editandoDatosNodo = false;
    this.mensajeActualizacionDatos = '';
    this.cargandoCuentaComercio = false;
    this.errorCuentaComercio = '';
    this.descripcionRegimenFiscal = '';
    this.commerceID = '';
    this.pldID = '';
    this.resultadosSiprelad = [];
    this.resultadoSiprelad = 'Consulta PLD pendiente de autorización en el BFF.';
    this.cargandoSiprelad = false;
    this.documentosProspecto = [];
    this.documentosProspectoPorNodo = {};
    this.documentosConfirmadosBffPorNodo = {};
    this.documentosBffConsultados = false;
    this.cargandoDocumentosProspecto = false;
    this.errorDocumentosProspecto = '';
    this.observacionesInternasMesaDigital = '';
    for (const form of [this.comercioForm, this.datosForm, this.accesosForm, this.liquidacionForm]) {
      form.reset({}, { emitEvent: false });
      form.disable({ emitEvent: false });
    }
    this.liquidacionForm.controls.cuentaFueraRed.setValue('', { emitEvent: false });
    this.contextoSeleccionado = {
  idComercio: '',
  idSirio: '',
  email: '',
  nivel: '',
  nombreComercial: '',
  rfc: ''
};
  }

  private consultarCuentaNodoBff(cambiosEsperados?: Record<string, unknown>): void {
    this.referenciadorDirecto = null;
    if (this.esperarContextoBff(() => this.consultarCuentaNodoBff(cambiosEsperados), false)) return;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado;
    if (!ref || !nodeRef || !this.buscarNodo(this.arbolServicio, nodeRef)) return;
    this.mostrarReferenciadorNodoBff(nodeRef);
    if (cambiosEsperados) this.cambiosNoConfirmados = structuredClone(cambiosEsperados);
    this.consultaCuentaBff?.unsubscribe();
    this.limpiarBusquedasPostales();
    this.editandoDatosNodo = false;
    this.contextoSeleccionado.idSirio = '';
    this.datosForm.disable({ emitEvent: false });
    this.liquidacionConfirmadaCatalogo = null;
    const consulta = ++this.consultaCuentaActual;
    this.cargandoCuentaComercio = true;
    this.errorCuentaComercio = '';
    if (cambiosEsperados) this.mensajeActualizacionDatos = 'Verificando los datos guardados…';
    const vigente = () => consulta === this.consultaCuentaActual
      && this.nodoSeleccionado === nodeRef && this.contextoBff?.commerce.ref === ref;
    this.consultaCuentaBff = this.consultaDuranteOperacion(() => this.contextoService.consultarInformacionNodo(ref, nodeRef)).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: respuesta => {
        if (!vigente()) return;
        this.cargandoCuentaComercio = false;
        if (respuesta?.success !== true || !respuesta.information || typeof respuesta.information !== 'object'
          || Array.isArray(respuesta.information)) {
          if (cambiosEsperados) this.mensajeActualizacionDatos = 'No fue posible confirmar el guardado mediante la consulta posterior.';
          this.errorCuentaComercio = 'Respuesta de información general no válida.';
          return;
        }
        const cuenta = respuesta.information;
        this.mantenimientoRefBff = respuesta.permissions?.activeMaintenance === true ? nodeRef : null;
        if (!this.mantenimientoActivoBff && !Object.values(cuenta).some(value => value !== null && value !== '' && value !== undefined)) {
          if (cambiosEsperados) this.mensajeActualizacionDatos = 'No fue posible confirmar el guardado mediante la consulta posterior.';
          this.errorCuentaComercio = 'No hay información general disponible para este nodo.';
          return;
        }
        this.liquidacionConfirmadaCatalogo = { nodo: this.claveActa, tipo: cuenta['dispersionAccount'] };
        this.consultarFechaCatalogo();
        this.cuentaNodoActual = cuenta;
        this.edicionAutorizadaBff = respuesta.permissions?.editInformation === true;
        this.codigoEdicionBff = this.codigoBffSeguro(respuesta.permissions?.editUnavailableCode);
        const privados = /(?:id$|^id|guid|sirio|token|password)/i;
        this.camposEdicionBff = (Array.isArray(respuesta.permissions?.editFields) ? respuesta.permissions.editFields : []).filter(campo =>
          typeof campo === 'string' && Object.hasOwn(this.datosForm.controls, campo) && (!privados.test(campo) || ['actividadId', 'giroId', 'locationID', 'locationIDComercial', 'locationIDRepresentante'].includes(campo)));
        // El BFF resuelve el catálogo; Angular sólo recibe la descripción.
        const tipoComercio = typeof cuenta['tipoComercio'] === 'string' && cuenta['tipoComercio'].trim()
          ? cuenta['tipoComercio'] : this.mantenimientoActivoBff ? '' : 'No disponible';
        // La verificación nunca debe reutilizar la captura local como evidencia del GET.
        this.datosForm.reset({}, { emitEvent: false });
        this.pintarCuentaComercio(cuenta, tipoComercio);
        if (this.modoContextoBff && this.puedeEditarDatosNodo) {
  this.editarDatosNodo();
}
        const mensajeVerificacion = this.mensajeActualizacionDatos;
        this.editarDatosNodo();
        this.mensajeActualizacionDatos = mensajeVerificacion;
        this.cargarLocalidadesRegistradas(cambiosEsperados);
      },
      error: error => {
        if (!vigente()) return;
        this.cargandoCuentaComercio = false;
        if (cambiosEsperados) this.mensajeActualizacionDatos = 'No fue posible confirmar el guardado mediante la consulta posterior.';
        this.errorCuentaComercio = error.status === 401
          ? 'La sesión expiró. Vuelve a iniciar sesión.'
          : error.status === 403 ? 'No tienes permiso para consultar este nodo.'
          : error.status === 404 ? 'La referencia del nodo ya no está disponible. Vuelve a buscar el comercio.'
          : error.error?.code === 'COMERCIOS_ACCOUNT_IDENTITY_UNVERIFIED'
            ? 'La información general sigue pendiente de verificación de pertenencia en el BFF.'
            : 'No fue posible consultar la información de este nodo.';
      }
    });
  }

  private consultarRelacionNodoBff(tipo: 'pld' | 'documentos', conservarCaptura = false, confirmarMantenimiento = false): void {
    if (this.esperarContextoBff(() => this.consultarRelacionNodoBff(tipo, conservarCaptura, confirmarMantenimiento), false)) return;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado;
    if (!ref || !nodeRef || !this.buscarNodo(this.arbolServicio, nodeRef)) return;
    const consulta = this.consultaCuentaActual;
    const vigente = () => consulta === this.consultaCuentaActual && this.nodoSeleccionado === nodeRef
      && this.contextoBff?.commerce.ref === ref;
    const fallo = (error?: { status?: number; error?: { code?: string; message?: unknown } }) => {
      if (!vigente()) return;
      const texto = error?.status === 503
        ? `Consulta ${tipo} bloqueada por el BFF (503).`
        : `No fue posible consultar ${tipo} de este nodo${error?.status ? ` (${error.status})` : ''}.`;
      const code = error?.error?.code;
      const detalle = typeof code === 'string' && /^COMERCIOS_[A-Z_]{1,80}$/.test(code) ? `${texto} Código: ${code}.` : texto;
      if (tipo === 'pld') {
        this.cargandoSiprelad = false; this.resultadosSiprelad = [];
        const mensaje = error?.error?.message;
        this.resultadoSiprelad = typeof mensaje === 'string' && mensaje.trim() ? mensaje : detalle;
      }
      else {
        this.cargandoDocumentosProspecto = false;
        this.documentosProspecto = [];
        this.documentosBffConsultados = false;
        delete this.documentosProspectoPorNodo[nodeRef];
        delete this.documentosConfirmadosBffPorNodo[nodeRef];
        this.errorDocumentosProspecto = error?.status === 403
          ? 'No tienes autorización para consultar los documentos'
          : 'No fue posible consultar los documentos';
        if ((this.procesandoRevisionDocumental || confirmarMantenimiento) && this.modalRegistro.tipo !== 'error') {
          this.mostrarModalRegistro('error', 'Verificación pendiente', 'La operación respondió, pero no se pudo actualizar la revisión documental. Vuelve a consultar el comercio antes de repetirla.');
        }
      }
    };
    if (tipo === 'pld') {
      this.consultaPldBff?.unsubscribe();
      this.cargandoSiprelad = true;
      this.resultadoSiprelad = 'Consultando resultado en listas SIPRELAD...';
      this.consultaPldBff = this.consultaDuranteOperacion(() => this.contextoService.consultarPldNodo(ref, nodeRef)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: respuesta => {
          if (!vigente()) return;
          if (respuesta?.success !== true || !Array.isArray(respuesta.pld)
            || respuesta.pld.some(row => !row || typeof row !== 'object')) { fallo(); return; }
          this.resultadosSiprelad = respuesta.pld.map(row => ({ rfc: row.rfc ?? '', nombre: row.nombre ?? '',
            fechaRegistro: row.fechaRegistro ?? '', coincidenciaListas: row.coincidenciaListas ?? '',
            categoria: row.categoria ?? '', fuente: row.fuente ?? '' }));
          this.resultadoSiprelad = this.resultadosSiprelad.length ? '' : 'No se encontraron registros relacionados con PLD';
          this.cargandoSiprelad = false;
        }, error: fallo
      });
    } else {
      this.credencialesElegiblesBff = false;
      this.documentosCredencialesAprobadosBff = false;
      this.consultaDocumentosBff?.unsubscribe();
      this.actaStatus = null; this.actaPermitida = false; this.progresoMD = null;
      ++this.solicitudActa;
this.cargandoActa = false;
this.actaConsultada = '';
      conservarCaptura = conservarCaptura || this.documentosPendientesRevalidacion.has(nodeRef);
      const capturaDocumentos = conservarCaptura ? this.documentosProspecto : [];
      const confirmados = this.documentosConfirmadosBffPorNodo[nodeRef] ?? {};
      if (!conservarCaptura) {
        this.documentosProspecto = [];
        delete this.documentosProspectoPorNodo[nodeRef];
        delete this.documentosConfirmadosBffPorNodo[nodeRef];
      }
      this.documentosBffConsultados = false;
      this.permisosPerfil12 = null;
      if (this.nivelSeleccionado === 'caja') return;
      this.revisionPermitidaBff = false;
      this.cargaMantenimientoBff = false;
      this.registroPermitidoBff = false;
      this.notificacionPermitidaBff = false;
      this.observacionesInternasCargadasBff = false;
      this.errorDocumentosProspecto = '';
      this.codigoRevisionBff = '';
      this.codigoNotificacionBff = '';
      this.cargandoDocumentosProspecto = true;
      this.consultaDocumentosBff = this.consultaDuranteOperacion(() => this.contextoService.consultarDocumentosNodo(ref, nodeRef)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: respuesta => {
          if (!vigente()) return;
          if (respuesta?.success !== true || !Array.isArray(respuesta.documents)
            || respuesta.documents.some(row => !row || typeof row.ref !== 'string')) { fallo(); return; }
          this.documentosProspecto = this.documentosDesdeRespuesta({ documents: respuesta.documents.map(row => ({
            ref: row.ref, name: row.name ?? '', documentType: row.documentType ?? '', status: row.status ?? ''
          })) });
          this.documentosConfirmadosBffPorNodo[nodeRef] = Object.fromEntries(this.documentosProspecto
            .filter(documento => typeof documento['ref'] === 'string' && typeof documento.status === 'string')
            .map(documento => [String(documento['ref']), String(documento.status)]));
          for (const documento of this.documentosProspecto) {
            const capturas = capturaDocumentos.filter(item => item['documentType'] === documento['documentType'] && item['name'] === documento['name']);
            if (capturas.length === 1 && this.documentosProspecto.filter(item => item['documentType'] === documento['documentType']).length === 1) {
              const anterior = capturas[0];
              if (confirmados[String(anterior['ref'])] === documento.status) documento.status = anterior.status;
            }
          }
          this.documentosBffConsultados = true;
          this.documentosPendientesRevalidacion.delete(nodeRef);
          if (!conservarCaptura) ++this.versionDocumentosBff;
          this.observacionesInternasCargadasBff = !this.ocultarObservacionesInternas && Object.hasOwn(respuesta, 'internalObservations')
            && (respuesta.internalObservations === null || typeof respuesta.internalObservations === 'string');
          if (this.ocultarObservacionesInternas) this.observacionesInternasMesaDigital = '';
          else if (!conservarCaptura) this.observacionesInternasMesaDigital = typeof respuesta.internalObservations === 'string' ? respuesta.internalObservations : '';
          this.progresoMD = respuesta.permissions?.reviewProgress ?? null;
          this.actaStatus = respuesta.permissions?.selectedCommerceStatus ?? null;
          this.padreExentoDocumentacionBff = respuesta.permissions?.documentationExempt === true;
          this.actaPermitida = respuesta.permissions?.actaConstitutiva === true;
          this.actaNodo = this.claveActa;
          if (
  this.mostrarActaConstitutiva &&
  (!conservarCaptura || !Object.hasOwn(this.textosActa, this.claveActa))
) {
  this.consultarInformacionActa();
} else if (this.mostrarActaConstitutiva) {
  this.actaConsultada = this.claveActa;
}
          this.revisionPermitidaBff = respuesta.permissions?.reviewDocuments === true;
          this.mantenimientoRefBff = respuesta.permissions?.activeMaintenance === true ? nodeRef : null;
          this.cargaMantenimientoBff = respuesta.permissions?.uploadDocuments === true;
          this.permisosPerfil12 = { nodo: this.claveActa,
            upload: respuesta.permissions?.uploadCostCatalog === true,
            notes: respuesta.permissions?.editInternalObservations === true,
            date: respuesta.permissions?.editCostCatalogDate === true };
          this.notificacionPermitidaBff = respuesta.permissions?.sendObservations === true;
          this.credencialesElegiblesBff = respuesta.permissions?.credentialsEligible === true;
          this.documentosCredencialesAprobadosBff = respuesta.permissions?.credentialsDocumentsApproved === true;
          this.registroPermitidoBff = respuesta.permissions?.registerClient === true;
          if (!conservarCaptura) this.emailNotificacionMesaDigital = respuesta.permissions?.notificationEmail ?? '';
          this.codigoRevisionBff = this.codigoBffSeguro(respuesta.permissions?.reviewUnavailableCode)
            || (!respuesta.permissions ? 'Permisos documentales ausentes en la respuesta del BFF.'
              : '');
          this.codigoNotificacionBff = this.codigoBffSeguro(respuesta.permissions?.notificationUnavailableCode)
            || (respuesta.permissions?.sendObservations === false ? 'El BFF no ha autorizado el envío de observaciones para este nodo.' : '');
          this.documentosProspectoPorNodo[nodeRef] = this.documentosProspecto;
          this.cargandoDocumentosProspecto = false;
          if (confirmarMantenimiento) {
            if (this.mantenimientoActivoBff) this.mostrarModalRegistro('success', 'Cambios guardados', 'La revisión documental fue confirmada sin cambiar el estatus comercial.');
            else this.mostrarModalRegistro('error', 'Verificación pendiente', 'Vuelve a consultar el comercio antes de repetir la operación.');
          }
          this.consultarFechaCatalogo();
        }, error: fallo
      });
    }
  }

  private readonly refreshSesion = inject(SessionRefreshService);
  private documentosPendientesRevalidacion = new Set<string>();
  private clavesCapturaDocumento: Record<string, string> = {};
  get contextoCapturaDocumento(): string {
    const nodo = this.clavesCapturaDocumento[this.nodoSeleccionado] ?? this.nodoSeleccionado;
    return this.modoContextoBff ? nodo + ':' + this.versionDocumentosBff : nodo;
  }
  private contextoPendienteBff = false;
  private recuperacionContextoBff?: Observable<void>;
  private operacionesContextoBff = 0;
  private readonly contextoLibreBff = new Subject<void>();
  private accionContextoPendiente = false;
  private ejecutandoAccionContexto = false;

  // Posponer la invocación, antes de capturar referencias y payloads; nunca repetir un envío.
  private esperarContextoBff(accion: () => void, escritura = true): boolean {
    if (this.ejecutandoAccionContexto || !this.modoContextoBff || (!this.refreshSesion.renovando && !this.contextoPendienteBff && !this.recuperacionContextoBff)) return false;
    if (this.contextoIrrecuperable || (escritura && this.accionContextoPendiente)) return true;
    if (escritura) this.accionContextoPendiente = true;
    this.refreshSesion.esperarRenovacion().pipe(
      switchMap(() => this.operacionesContextoBff ? this.contextoLibreBff.pipe(take(1)) : of(undefined)),
      switchMap(() => this.asegurarContextoBff()),
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { if (escritura) this.accionContextoPendiente = false; })
    ).subscribe({ next: () => { if (escritura) this.accionContextoPendiente = false; this.ejecutandoAccionContexto = true;
      try { accion(); } finally { this.ejecutandoAccionContexto = false; } },
      error: () => { this.mensajeObservacionesCliente = 'No fue posible recuperar el contexto. La captura se conserva; intenta nuevamente.'; } });
    return true;
  }

  private operacionContextoBff<T>(solicitud: () => Observable<T>): Observable<T> {
    return defer(() => {
      this.operacionesContextoBff++;
      return defer(solicitud).pipe(finalize(() => {
        if (--this.operacionesContextoBff === 0) {
          this.contextoLibreBff.next();
          if (this.contextoPendienteBff) this.renovarContextoBff();
        }
      }));
    });
  }

  private nodoInicialBff = '';
  private renovandoContextoBff = false;
  private contextoIrrecuperable = false;
  private contextoSinRecarga = '';
  private vigenciaTimer?: ReturnType<typeof setTimeout>;

  private renovarContextoBff(): void {
    this.contextoPendienteBff = true;
    if (this.operacionesContextoBff) {
      // Retener la evidencia hasta poder revalidar sin invalidar operaciones en curso.
      const ref = this.contextoBff?.commerce.ref, node = this.nodoSeleccionado;
      if (ref && node) this.contextoService.vigenciaContexto(ref, node).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ error: () => {} });
      return;
    }
    this.asegurarContextoBff().subscribe({ error: () => {} });
  }

  private asegurarContextoBff(): Observable<void> {
    if (this.recuperacionContextoBff) return this.recuperacionContextoBff;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado || ref;
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!ref || !nodeRef || !uuid.test(ref) || !uuid.test(nodeRef) ) return of(undefined);
    clearTimeout(this.vigenciaTimer);
    this.renovandoContextoBff = true;
    const generation = this.consultaCuentaActual;
    const vigente = () => generation === this.consultaCuentaActual && this.contextoBff?.commerce.ref === ref
      && (this.nodoSeleccionado || ref) === nodeRef;
    const fallo = (error?: { status?: number; error?: { code?: string } }) => {
      if (!vigente()) return;
      if ((error?.status === 401 && !this.sesionPortal.hasValidSession()) ||
          ['COMERCIOS_FORBIDDEN', 'COMERCIOS_RESOURCE_FORBIDDEN', 'COMERCIOS_REFERENCE_NOT_FOUND'].includes(error?.error?.code ?? '')) {
        this.contextoIrrecuperable = true;
        this.errorContexto = 'La selección ya no puede verificarse. Selecciona nuevamente el comercio autorizado.';
      } else {
        this.mensajeObservacionesCliente = 'No fue posible verificar el contexto temporalmente. La captura se conserva.';
      }
    };
    const recuperacion = this.refreshSesion.esperarRenovacion().pipe(
      switchMap(() => this.contextoService.vigenciaContexto(ref, nodeRef)),
      switchMap(state => {
        if (!vigente()) return EMPTY;
        if (!state.success || !Number.isFinite(state.expiresAt)) throw new Error('Vigencia inválida');
        if (state.valid && state.expiresAt > Date.now()) {
          this.vigenciaTimer = setTimeout(() => { if (this.contextoBff?.commerce.ref === ref) this.renovarContextoBff(); }, state.expiresAt - Date.now() + 25);
          this.contextoPendienteBff = false;
          return of(null);
        }
        return this.contextoService.renovarContexto(ref, nodeRef);
      }),
      tap(result => {
        if (!result || !vigente()) return;
        const selected = Array.isArray(result?.tree) && Number.isInteger(result.selectedIndex)
          ? result.tree[result.selectedIndex]?.ref : undefined;
        if (!result.success || !uuid.test(result.commerce?.ref ?? '') || result.commerce.ref === ref ||
            !selected || !uuid.test(selected) || result.tree.some(n => !uuid.test(n.ref))) throw new Error('Contexto renovado inválido');
        const aliases = result.referencesMap;
        if (!aliases || aliases[nodeRef] !== selected || aliases[ref] !== result.commerce.ref) throw new Error('Mapa de referencias no confirmado');
        // Replace only navigation capabilities; preserve forms, current step and draft text.
        this.consultaArbolBff?.unsubscribe();
        this.consultaCuentaBff?.unsubscribe();
        this.consultaDocumentosBff?.unsubscribe();
        this.consultaPldBff?.unsubscribe();
        ++this.consultaCuentaActual;
        this.cargandoCuentaComercio = false;
        this.cargandoArbol = false;
        this.cargandoSiprelad = false;
        const remap = <T>(values: Record<string, T>): Record<string, T> => Object.fromEntries(
          Object.entries(values).filter(([key]) => !!aliases[key]).map(([key, value]) => [aliases[key], value]));
        const textoActa = this.textoActa;
        this.clavesCapturaDocumento = Object.fromEntries(Object.entries(aliases).map(([oldRef, newRef]) =>
          [newRef, this.clavesCapturaDocumento[oldRef] ?? oldRef]));
        this.textosActa = Object.fromEntries(Object.entries(this.textosActa).flatMap(([key, value]) => {
          const [root, node] = key.split(':');
          return aliases[root] && aliases[node] ? [[`${aliases[root]}:${aliases[node]}`, value]] : [];
        }));
        this.pasosCompletados = new Set([...this.pasosCompletados].flatMap(key => {
          const [node, step] = key.split(':');
          return aliases[node] ? [`${aliases[node]}:${step}`] : [];
        }));
        this.pldPorNodo = remap(this.pldPorNodo);
        this.comercioPorNodo = remap(this.comercioPorNodo);
        this.datosPorNodo = remap(this.datosPorNodo);
        this.accesosPorNodo = remap(this.accesosPorNodo);
        this.liquidacionPorNodo = remap(this.liquidacionPorNodo);
        this.documentosProspectoPorNodo = remap(this.documentosProspectoPorNodo);
        this.documentosConfirmadosBffPorNodo = remap(this.documentosConfirmadosBffPorNodo);
        this.nodosColapsados = new Set([...this.nodosColapsados].filter(id => aliases[id]).map(id => aliases[id]));
        this.contextoBff = { ...this.contextoBff!, commerce: { ...this.contextoBff!.commerce, ref: result.commerce.ref } };
       this.arbolServicio = this.arbolPlanoPorProfundidad(
  result.tree.map(n => ({
    id: n.ref,
    name: n.name ?? '',
    levelType: n.levelType,
    depth: n.depth,
    status: n.status
  }))
);
 this.nodoSeleccionado = selected;
        this.nodoInicialBff = selected;
        this.contextoSeleccionado.idComercio = selected;
        this.textoActa = textoActa;
        this.documentosPendientesRevalidacion.add(selected);
        this.contextoPendienteBff = false;
        this.errorContexto = '';
        this.errorArbol = '';
        this.contextoIrrecuperable = false;
        // Revalidar documentos al terminar el reemplazo de capacidades.
        this.consultarRelacionNodoBff('documentos', true);
        this.contextoSinRecarga = result.commerce.ref + '/' + selected;
        void this.router.navigate([], { relativeTo: this.route, replaceUrl: true,
          queryParams: {
  ref: result.commerce.ref,
  nodeRef: selected,
  origen: this.origenConsultaComercios ? 'consulta' : 'dashboard'
} }).catch(() => {
            this.mensajeObservacionesCliente = 'El contexto se recuperó, pero no fue posible actualizar la dirección de navegación.';
          });
      }),
      map(() => undefined),
      catchError(error => { fallo(error); return throwError(() => error); }),
      finalize(() => { this.renovandoContextoBff = false; this.recuperacionContextoBff = undefined; }),
      takeUntilDestroyed(this.destroyRef),
      shareReplay({ bufferSize: 1, refCount: true })
    );
    this.recuperacionContextoBff = recuperacion;
    return recuperacion;
  }

  private cargarContextoBff(): void {
    this.route.queryParamMap.pipe(
      switchMap(params => {
        if (this.contextoSinRecarga === params.get('ref') + '/' + params.get('nodeRef')) {
          this.contextoSinRecarga = '';
          return EMPTY;
        }
        clearTimeout(this.vigenciaTimer);
        this.contextoIrrecuperable = false;
        this.consultaArbolBff?.unsubscribe();
        this.limpiarDetalleBff();
        this.arbolServicio = [];
        this.nodoSeleccionado = '';
        this.cargandoArbol = false;
        this.errorArbol = '';
        this.contextoBff = null;
        this.errorContexto = '';
        this.cargandoContexto = true;
        this.nodoInicialBff = params.get('nodeRef') || '';
        const ref = params.get('ref') || '';
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref)) {
          this.errorContexto = 'Referencia no válida. Vuelve a buscar el comercio.';
          return of(null);
        }
        return this.contextoService.consultarContexto(ref).pipe(
          map(value => {
            if (!value.success || value.commerce?.ref !== ref) throw new Error('Contexto inválido');
            return value;
          }),
          catchError(() => {
            this.errorContexto = 'No fue posible consultar este comercio. Vuelve a buscarlo e inténtalo nuevamente.';
            return of(null);
          })
        );
      }), takeUntilDestroyed(this.destroyRef)
    ).subscribe(value => {
      this.cargandoContexto = false;
      if (!value) return;
      this.contextoBff = value;
      const c = value.commerce;

      this.contextoSeleccionado = {
  idComercio: c.ref,
  idSirio: '',
  email: c.email || '',
  nivel: c.nivel,
        nombreComercial: c.nameCommerce || '', rfc: c.rfc || '' };
      this.comercioForm.patchValue({ nivel: c.nivel }, { emitEvent: false });
      this.datosForm.patchValue({ nombreComercial: c.nameCommerce || '', razonSocial: c.businessName || '',
        rfc: c.rfc || '', correo: c.email || '', telefono: c.phoneNumber || '' }, { emitEvent: false });
      this.consultarArbolEdicion();
    });
  }

  constructor() {
    this.datosForm.controls.codigoPostal.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(cp => this.buscarCodigoPostalFiscalInterno(cp));

    this.datosForm.controls.codigoPostalComercial.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(cp => this.buscarCodigoPostalAdicionalInterno(cp, 'DC'));

    this.datosForm.controls.codigoPostalRepresentante.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(cp => this.buscarCodigoPostalAdicionalInterno(cp, 'REP'));

    this.cargarContextoBff();
    this.destroyRef.onDestroy(() => clearTimeout(this.vigenciaTimer));
    inject(SessionRefreshService).renovada$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.renovarContextoBff());
  }

  get arbol(): NodoRegistro[] {
    if (this.modoContextoBff) return this.arbolServicio;
    if (this.arbolServicio.length) return this.arbolServicio;
    if (this.nodeIDEdicion) return [];

    return [{
      id: 'sub-afiliado-1',
      nombre: 'Sub Afiliado Norte',
      nivel: 'sub-afiliado',
      hijos: Array.from({ length: this.entidades }, (_, index) => this.crearEntidad(index + 1))
    }];
  }

  get camposDatosGenerales(): string[] {
    const nivel = this.comercioForm.getRawValue().nivel;
    const tipo = this.comercioForm.getRawValue().tipoComercio;
    const campos = this.datosGeneralesPorTipo[['Referenciador', 'Comisionista'].includes(nivel) ? nivel : tipo];
    // La falta de catálogo no debe ocultar los datos recibidos de la cuenta.
    return campos?.length ? campos : this.datosGeneralesPorTipo['Empresa Grupo'];
  }

  get esMesaDigitalSesion(): boolean {
    if (this.modoContextoBff) return false;
    const role = this.sesionPortal.getUserData()?.idRol;
    return this.sesionPortal.hasValidSession() && (role === 2 || role === '2');
  }

  get esCajaSesion(): boolean {
    if (this.modoContextoBff) return false;
    return Number(this.sesionPortal.getSessionValue('idRol')) === 6;
  }

  get soloConsulta(): boolean {
  return this.mantenimientoSoloConsultaBff ||
    !this.esMesaDigitalSesion;
}

  get puedeCapturarLiquidacionConsulta(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;

  return this.esMesaDigitalSesion && !!this.nodeIDEdicion
      && this.nivelSeleccionado !== 'caja' && !!this.cuentaNodoActual
      && !this.cargandoCuentaComercio && !this.errorCuentaComercio
      && !['NETWORK', 'OTHER_BANK', 'OTHER_BANK_AND_NETWORK'].includes(
        this.valorCuenta(this.cuentaNodoActual, ['dispersionAccount'])
      );
  }

  liquidacionConsultaGuardada(opcion: string): void {
    const dispersion: Record<string, string> = {
      'en-red': 'NETWORK',
      'otros-bancos': 'OTHER_BANK',
      'otros-bancos-en-red': 'OTHER_BANK_AND_NETWORK'
    };
    if (!this.cuentaNodoActual || !dispersion[opcion]) return;
    this.cuentaNodoActual['dispersionAccount'] = dispersion[opcion];
    this.liquidacionForm.controls.cuentaFueraRed.setValue(opcion, { emitEvent: false });
  }

  get liquidacionDesconocida(): boolean {
    const valor = this.cuentaNodoActual?.['dispersionAccount'];
    return typeof valor === 'string' && valor.trim() !== ''
      && !['NETWORK', 'OTHER_BANK', 'OTHER_BANK_AND_NETWORK'].includes(valor);
  }

  get opcionLiquidacionConsulta(): string {
    const opciones: Record<string, string> = {
      'otros-bancos': 'Otros Bancos',
      'en-red': 'En Red',
      'otros-bancos-en-red': 'Otros Bancos y En Red'
    };
    return opciones[this.liquidacionForm.controls.cuentaFueraRed.value] || '';
  }

  get cuentasLiquidacionConsulta(): Array<{ institutionName: string; account: string }> {
    const cuentas = this.modoContextoBff ? this.cuentaNodoActual?.['settlementAccounts'] : null;
    if (!Array.isArray(cuentas)) return [];
    return cuentas.filter((cuenta): cuenta is { institutionName: string; account: string } =>
      !!cuenta && typeof cuenta.institutionName === 'string' && !!cuenta.institutionName.trim()
      && typeof cuenta.account === 'string' && /^\*+\d{4}$/.test(cuenta.account));
  }

  get esEdicionPendiente(): boolean {
    return this.pendienteRevisionEdicion && !!this.nodeIDEdicion;
  }

 get mostrarCapturaFinalPendiente(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;

  return this.esEdicionPendiente &&
    !this.esMesaDigitalSesion &&
    !this.esCajaSesion &&
    this.nivelSeleccionado !== 'caja';
}

  get capturaFinalHabilitada(): boolean {
    return this.mostrarCapturaFinalPendiente
      && !this.cargandoDocumentosProspecto
      && !this.errorDocumentosProspecto
      && this.documentosNodoValidados(this.nodoSeleccionado);
  }

  versionDocumentosBff = 0;
  private registroPermitidoBff = false;
  private revisionPermitidaBff = false;
  private notificacionPermitidaBff = false;
  private observacionesInternasCargadasBff = false;
  codigoEdicionBff = '';
  codigoRevisionBff = '';
  codigoNotificacionBff = '';

  get puedeRevisarDocumentosBff(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  if (this.esPerfil12) return false;

  return this.modoContextoBff && !this.documentacionInicialExenta && this.puedeVerRevisionDocumental && this.revisionPermitidaBff
    && !!this.nodoSeleccionado && !this.cargandoDocumentosProspecto
    && !this.guardandoRevisionDocumentos && !this.registrandoCliente
    && !this.errorDocumentosProspecto && (this.documentosProspecto.length > 0 || ((this.esPerfilConsulta11 || this.mantenimientoActivoBff) && this.documentosBffConsultados));
}

  get puedeNotificarBff(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  if (this.mantenimientoActivoBff) return false;
  if (this.esPerfil12) return false;
  return this.modoContextoBff && this.nivelSeleccionado !== 'caja'
    && this.puedeVerRevisionDocumental && this.notificacionPermitidaBff
    && !!this.nodoSeleccionado && !this.cargandoDocumentosProspecto
    && !this.enviandoNotificacionMesaDigital;
}

 get mostrarObservacionesConsultaBff(): boolean {
  if (this.ocultarObservacionesInternas) return false;

  return this.modoContextoBff && this.observacionesInternasCargadasBff
    && !this.cargandoDocumentosProspecto && !this.errorDocumentosProspecto;
}
get puedeFinalizarDocumentosBff(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  if (this.esPerfil12) return false;

  if (!this.modoContextoBff || this.renovandoContextoBff || this.contextoIrrecuperable
    || this.registrandoCliente || this.guardandoRevisionDocumentos
    || this.cargandoDocumentosProspecto || this.errorDocumentosProspecto) return false;

  if (this.flujoRevisionBancaria) {
    const selected = this.progresoMD?.nodes.find(node => node.ref === this.nodoSeleccionado);
    if (!selected || !this.puedeVerRevisionDocumental || !this.revisionPermitidaBff) return false;
    return selected.requiresBankReview === false ? !!this.progresoMD?.nextRef : this.puedeRevisarDocumentosBff;
  }
  if (this.mostrarRegistrarClienteDocumentos) {
    return this.documentosValidadosParaRegistro(this.documentosProspecto);
  }

  return this.puedeRevisarDocumentosBff;
}

  get documentacionSoloConsulta(): boolean {
  if (this.mantenimientoSoloConsultaBff) return true;
  if (this.mantenimientoActivoBff) return !(this.puedeVerRevisionDocumental && (this.revisionPermitidaBff || this.cargaMantenimientoBff));
  if (this.esPerfil12) return !(this.perfil12En33 || this.perfil12En19);

  return this.modoContextoBff
    ? !(this.puedeVerRevisionDocumental &&
      (this.revisionPermitidaBff || this.notificacionPermitidaBff || this.mostrarRegistrarClienteDocumentos))
    : !this.esMesaDigitalSesion;
}
  get pasosVisiblesRegistro() {
    return this.seccionesOrdenadas.map((seccion, index) => ({
      id: seccion.id, numero: index + 1, titulo: seccion.titulo
    }));
  }

  get seccionesOrdenadas(): SeccionRegistro[] {
    if (this.nivelSeleccionado === 'caja') return this.secciones.filter(seccion => seccion.id === 'comercio');
    return ['comercio', 'datos', 'documentos', 'liquidacion', 'accesos']
      .flatMap(id => this.secciones.filter(seccion => seccion.id === id));
  }

  get seccionesVisibles(): SeccionRegistro[] {
    // La captura pendiente usa los componentes que envían liquidación y accesos.
    // Las cajas únicamente muestran los datos del comercio.
    return this.capturaFinalHabilitada
      ? this.seccionesOrdenadas.filter(seccion => !['liquidacion', 'accesos'].includes(seccion.id))
      : this.seccionesOrdenadas;
  }

   get esNodoAgrupador(): boolean {
    const tipoComercio = this.comercioForm.getRawValue()
      .tipoComercio.trim().toLowerCase();

    return ['entidad', 'sub-afiliado'].includes(this.nivelSeleccionado)
      && tipoComercio.includes('agrupadora');
  }

  get seccionesCardsVisibles(): SeccionRegistro[] {
  if (this.modoContextoBff) {
    return this.seccionesOrdenadas.filter(seccion => {
      if (!this.esNodoAgrupador) return true;

      return !['documentos', 'liquidacion'].includes(seccion.id);
    });
  }

  if (this.nivelSeleccionado === 'caja') return this.seccionesOrdenadas;
  if (!this.mostrarSoloPasosTresCincoRegistroTemporal) return this.seccionesVisibles;
  return this.seccionesVisibles.filter(seccion => ['liquidacion', 'accesos', 'documentos'].includes(seccion.id));
}

  get mostrarArbolRegistro(): boolean {
    if (this.modoContextoBff) return this.contextoBff?.capabilities['tree'] === true;
    return !this.ocultarArbolRegistroTemporal;
  }

  numeroPasoRegistro(id: SeccionRegistro['id']): number {
    return ['comercio', 'datos', 'documentos', 'liquidacion', 'accesos'].indexOf(id) + 1;
  }

  get documentosVisibles(): DocumentoRequerido[] {
    if (this.modoContextoBff) {
      if (this.cargandoDocumentosProspecto || this.errorDocumentosProspecto) return [];
      return this.documentosProspecto.map((documento, index) => this.documentoRequeridoDesdeProspecto(documento, index));
    }
    if (this.esNodoExistente && this.documentosProspecto.length) {
      return this.documentosProspecto
        .map((documentoProspecto, index) => this.documentoRequeridoDesdeProspecto(documentoProspecto, index))
        .sort((a, b) => a.numero - b.numero);
    }

    if (this.nodeIDEdicion) return [];

    const nivel = this.comercioForm.getRawValue().nivel;
    const tipo = this.comercioForm.getRawValue().tipoComercio;
    const tipoEfectivo = ['Referenciador', 'Comisionista'].includes(nivel) ? nivel : tipo;
    const reglas = this.documentosPorTipoComercio[tipoEfectivo] ?? [];
    return reglas.map(regla => {
      const documento = this.documentos.find(item => item.numero === regla.numero);
      if (!documento) return undefined;
      const documentoVisible = { ...documento, obligatorio: regla.obligatorio };
      if (this.esNodoExistente) {
        const documentoProspecto = this.documentoProspectoPara(documentoVisible);
        documentoVisible.archivoNombre = this.nombreDocumentoCargado(documentoVisible, documentoProspecto);
        documentoVisible.archivoUrl = this.urlDocumentoCargado(documentoProspecto);
        documentoVisible.archivoId = this.idDocumentoCargado(documentoProspecto);
        documentoVisible.s3Key = this.s3KeyDocumentoCargado(documentoProspecto);
        documentoVisible.tipoArchivo = this.tipoDocumentoCargado(documentoProspecto);
        documentoVisible.estado = this.estadoDocumentoCargado(documentoProspecto);
        documentoVisible.estatusRevision = this.estatusRevisionDocumento(documentoProspecto);
      }
      return this.esNodoExistente ? documentoVisible : Object.assign(documento, { obligatorio: regla.obligatorio });
    }).filter((documento): documento is DocumentoRequerido => !!documento);
  }

  // Solo presentación: partición estable sin alterar documentos ni sus referencias.
  get documentosOrdenados(): DocumentoRequerido[] {
  const documentos = [...this.documentosVisibles];

  const catalogos = new Set(
    this.documentosProspecto
      .filter(documento => this.esCatalogoCostos(documento))
      .map(documento => String(documento['ref'] || ''))
  );

  const esCatalogo = (documento: DocumentoRequerido): boolean =>
    documento.numero === 17 ||
    (!!documento.archivoId && catalogos.has(documento.archivoId));

  if (this.esPerfil12 && this.puedeSubirDocumentoBff) {
    const indice = documentos.findIndex(esCatalogo);

    if (indice !== -1) {
      documentos[indice] = {
        ...documentos[indice],
        numero: 17
      };
    } else if (catalogos.size === 0) {
      const catalogo = this.documentos.find(
        documento => documento.numero === 17
      );

      if (catalogo) {
        documentos.push(catalogo);
      }
    }
  }

  return [
    ...documentos.filter(documento => !esCatalogo(documento)),
    ...documentos.filter(esCatalogo)
  ];
}
  private esCatalogoCostos(documento: DocumentoProspectoApi): boolean {
    return documento.documentType === 'CAT_COSTOS' || String(documento.documentType) === '17'
      || this.normalizarTexto(String(documento['name'] ?? '')) === this.normalizarTexto('CATÁLOGO DE COSTOS');
  }

  get documentosCargados(): number { return this.documentosVisibles.filter(documento => !!(documento.archivo || documento.archivoNombre)).length; }
  get documentosPendientes(): number { return this.documentosVisibles.filter(documento => documento.obligatorio && !(documento.archivo || documento.archivoNombre)).length; }
  get esNodoExistente(): boolean { return !this.nodosNuevos.has(this.nodoSeleccionado); }
  get mostrarPasoAccesos(): boolean { return this.nivelSeleccionado !== 'caja'; }
  get esEdicionCaja(): boolean { return !!this.nodeIDEdicion && this.nivelSeleccionado === 'caja'; }
  get esSucursalAgrupadora(): boolean {
    return this.comercioForm.getRawValue().nivel === 'Sucursal'
      && this.comercioForm.getRawValue().tipoComercio === 'Sucursales de Grupo';
  }
  get usuariosAcceso(): UsuarioAccesoConfig[] {
    if (this.esSucursalAgrupadora) {
      return [this.usuariosAccesoBase.controlador, this.usuariosAccesoBase.supervisor];
    }

    const cuentaLiquidacion = this.liquidacionForm.controls.cuentaFueraRed.value;
    if (cuentaLiquidacion === 'otros-bancos-en-red') {
      return [this.usuariosAccesoBase.fac, this.usuariosAccesoBase.tkt];
    }

    if (cuentaLiquidacion === 'otros-bancos' || cuentaLiquidacion === 'en-red' || cuentaLiquidacion === 'si') {
      return [this.usuariosAccesoBase.admin];
    }

    return [this.usuariosAccesoBase.admin];
  }
  get nivelesNodoActual(): string[] {
    const nivel = this.comercioForm.getRawValue().nivel;
    return nivel ? [nivel] : this.niveles;
  }
  get mostrarInfoFiscalEntidadSucursal(): boolean { return false; }
  get nivelSeleccionado(): NivelNodo { return this.buscarNodo(this.arbol, this.nodoSeleccionado)?.nivel ?? 'sucursal'; }

  private consultarResultadoSiprelad(): void {
    if (this.modoContextoBff) { this.consultarRelacionNodoBff('pld'); return; }
    const consulta = ++this.consultaSipreladActual;
    const nodoId = this.nodoSeleccionado;
    const pldID = this.pldID;
    this.resultadosSiprelad = [];
    if (!pldID || pldID === 'ND') {
      this.resultadoSiprelad = 'No hay una consulta PLD disponible para este comercio.';
      this.cargandoSiprelad = false;
      return;
    }
    this.pldPorNodo[nodoId] = pldID;
    this.cargandoSiprelad = true;
    this.resultadoSiprelad = 'Consultando resultado en listas SIPRELAD...';
    this.sipreladService.consultarResultadoPld(pldID).subscribe({
      next: resultados => {
        if (consulta !== this.consultaSipreladActual || nodoId !== this.nodoSeleccionado || pldID !== this.pldID) return;
        this.resultadosSiprelad = resultados;
        this.resultadoSiprelad = resultados.length
          ? ''
          : 'No se encontraron registros relacionados con PLD';
        this.cargandoSiprelad = false;
      },
      error: () => {
        if (consulta !== this.consultaSipreladActual || nodoId !== this.nodoSeleccionado || pldID !== this.pldID) return;
        this.resultadosSiprelad = [];
        this.resultadoSiprelad = 'No fue posible consultar el resultado de SIPRELAD.';
        this.cargandoSiprelad = false;
      }
    });
  }

  private consultarDocumentosProspecto(): void {
    if (this.modoContextoBff) { this.consultarRelacionNodoBff('documentos'); return; }
    if (this.nivelSeleccionado === 'caja' || !this.commerceID || this.commerceID === 'ND') {
      this.documentosProspecto = [];
      this.cargandoDocumentosProspecto = false;
      this.errorDocumentosProspecto = '';
      return;
    }

    const nodoId = this.nodoSeleccionado;
    const commerceID = this.commerceID;
    this.cargandoDocumentosProspecto = true;
    this.errorDocumentosProspecto = '';
    this.documentosProspectoService.consultarDocumentos(commerceID).subscribe({
      next: respuesta => {
        if (nodoId !== this.nodoSeleccionado || commerceID !== this.commerceID) return;
        if (respuesta.success === false) {
          this.documentosProspecto = [];
          this.errorDocumentosProspecto = respuesta.error?.message || 'No fue posible consultar los documentos del comercio.';
          this.cargandoDocumentosProspecto = false;
          return;
        }

        this.documentosProspecto = this.documentosDesdeRespuesta(respuesta);
        this.documentosProspectoPorNodo[this.nodoSeleccionado] = this.documentosProspecto;
        this.observacionesInternasMesaDigital = respuesta.internalObservations ?? '';
        this.cargandoDocumentosProspecto = false;
      },
      error: () => {
        if (nodoId !== this.nodoSeleccionado || commerceID !== this.commerceID) return;
        this.documentosProspecto = [];
        this.errorDocumentosProspecto = 'No fue posible consultar los documentos del comercio.';
        this.cargandoDocumentosProspecto = false;
      }
    });
  }

  private consultarCuentaComercio(sirioIdNodo?: string): void {
    this.referenciadorDirecto = null;
    if (this.modoContextoBff) { this.consultarCuentaNodoBff(); return; }
    const sirioId = (sirioIdNodo || this.comercioSeleccionado.idComercio).trim();
    if (!sirioId) return;

    this.cuentaNodoActual = null;
    this.editandoDatosNodo = false;
    this.mensajeActualizacionDatos = '';
    const consulta = ++this.consultaCuentaActual;
    this.cargandoCuentaComercio = true;
    this.errorCuentaComercio = '';
    this.liquidacionForm.controls.cuentaFueraRed.setValue('', { emitEvent: false });
    this.comercioForm.patchValue({ tipoComercio: '' }, { emitEvent: false });
    this.cuentaComercioService.consultarCuenta(sirioId).pipe(
      switchMap(respuesta => {
        const cuenta = this.registroCuentaDesdeRespuesta(respuesta);
        return this.consultarTipoComercioCuenta(cuenta).pipe(
          map(tipoComercio => ({ cuenta, tipoComercio }))
        );
      })
    ).subscribe({
      next: ({ cuenta, tipoComercio }) => {
        if (consulta !== this.consultaCuentaActual) return;
        this.cuentaNodoActual = cuenta;
        const pldIDAnterior = this.pldID;
        this.actualizarIdentificadoresDesdeCuenta(cuenta);
        this.pintarCuentaComercio(cuenta, tipoComercio);
        if (this.pldID !== pldIDAnterior) this.consultarResultadoSiprelad();
        this.consultarDocumentosProspecto();
        this.cargandoCuentaComercio = false;
        this.editarDatosNodo();
      },
      error: () => {
        if (consulta !== this.consultaCuentaActual) return;
        this.errorCuentaComercio = 'No fue posible consultar los datos del comercio.';
        this.cargandoCuentaComercio = false;
      }
    });
  }

  private consultarTipoComercioCuenta(cuenta: Record<string, unknown>): Observable<string> {
    const nivel = Number(this.valorCuenta(cuenta, ['idAffiliationLevel', 'idAffilationLevel']));
    const tiposPorNivel: Record<number, string> = {
      3: 'Empresa Holding',
      4: 'Empresa Grupo',
      5: 'Sucursales de Grupo',
      6: 'Cuenta Terminal',
    };
    return of(tiposPorNivel[nivel] ?? '');
  }

  private consultarArbolEdicion(): void {
    if (this.esperarContextoBff(() => this.consultarArbolEdicion(), false)) return;
    if (this.modoContextoBff) {
      const ref = this.contextoBff?.commerce.ref;
      if (!ref || this.contextoBff?.capabilities['tree'] !== true) return;
      this.consultaArbolBff?.unsubscribe();
      this.limpiarDetalleBff();
      this.arbolServicio = [];
      this.referenciadoresPorNodo = {};
      this.nodoSeleccionado = '';
      this.cargandoArbol = true;
      this.errorArbol = '';
      this.consultaArbolBff = this.operacionContextoBff(() => this.contextoService.consultarArbol(ref)).pipe(
        map(response => {
          if (!response.success || !Array.isArray(response.tree)) throw new Error('Árbol inválido');
          const seen = new Set<string>();
          let previousDepth = -1;
          const nodes = response.tree.map((node, index) => {
            if (!node || typeof node.ref !== 'string' || !node.ref || seen.has(node.ref)
              || !Number.isInteger(node.depth) || node.depth < 0 || node.depth > previousDepth + 1
              || (index > 0 && node.depth === 0) || ![3, 4, 5, 6, 7].includes(node.levelType)) throw new Error('Nodo inválido');
            seen.add(node.ref);
            previousDepth = node.depth;
            // id es solo la referencia opaca pública; nunca un identificador upstream.
            return {
  id: node.ref,
  name: node.name ?? '',
  levelType: node.levelType,
  depth: node.depth,
  status: node.status
};
          });
          this.referenciadoresPorNodo = Object.fromEntries(response.tree.map(node => [node.ref, node.referenced ?? null]));
          return this.arbolPlanoPorProfundidad(nodes);
        }), takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: tree => {
          this.arbolServicio = tree;
          this.cargandoArbol = false;
          const selected = this.nodoInicialBff ? this.buscarNodo(tree, this.nodoInicialBff) : tree[0];
          if (selected) {
            this.seleccionarNodo(selected);
            this.abrirRutaNodo(tree, selected.id);
          } else if (this.nodoInicialBff) {
            this.errorArbol = 'El nodo seleccionado ya no está disponible en el árbol autorizado.';
          }
        },
        error: () => {
          this.arbolServicio = [];
          this.cargandoArbol = false;
          this.errorArbol = 'No fue posible consultar el árbol del comercio.';
        }
      });
      return;
    }
    if (!this.nodeIDEdicion) return;

    this.cargandoArbol = true;
    this.errorArbol = '';
    const status = this.mostrarMesaDigitalProspecto ? undefined : 0;
    this.arbolNodosService.obtenerArbol(this.nodeIDEdicion, undefined, status).subscribe({
      next: respuesta => {
        this.arbolServicio = this.nodosRegistroDesdeArbol(respuesta);
        this.cargandoArbol = false;

        const nodoSeleccionado = this.buscarNodo(this.arbolServicio, this.nodeIDEdicion)
          ?? this.buscarPrimerNodoPorNivel(this.arbolServicio, this.nivelApiARegistro(this.comercioSeleccionado.nivel));
        if (!nodoSeleccionado) return;

        this.abrirRutaNodo(this.arbolServicio, nodoSeleccionado.id);
        this.seleccionarNodoPorId(nodoSeleccionado.id);
        this.precargarDocumentosRuta(nodoSeleccionado.id);
      },
      error: () => {
        this.errorArbol = 'No fue posible consultar el árbol del comercio.';
        this.cargandoArbol = false;
      }
    });
  }

  private nodosRegistroDesdeArbol(respuesta: unknown): NodoRegistro[] {
    const nodos = this.listaNodosArbol(respuesta);
    if (nodos.some(nodo => nodo.depth !== undefined)) return this.arbolPlanoPorProfundidad(nodos);

    return nodos.map(nodo => this.nodoRegistroDesdeApi(nodo)).filter((nodo): nodo is NodoRegistro => !!nodo);
  }

  private nodoRegistroDesdeApi(nodo: ArbolNodoApi, indice = 0): NodoRegistro | null {
    if (!nodo || typeof nodo !== 'object') return null;

    const id = this.valorNodo(nodo, ['nodeID', 'idNode', 'id', 'contextID', 'entityID', 'terminalID', 'terminalUserID']) || `nodo-${indice + 1}`;
    const hijos = this.hijosNodosArbol(nodo).map((hijo, index) => this.nodoRegistroDesdeApi(hijo, index)).filter((hijo): hijo is NodoRegistro => !!hijo);

    return {
      id,
      nombre: this.valorNodo(nodo, ['name', 'nodeName', 'contextDescription', 'nameCommerce', 'businessName', 'tuName', 'description']) || id,
      nivel: this.nivelNodoDesdeApi(nodo),
      idSirio: this.valorNodo(nodo, ['idSirio', 'sirioId', 'entitySonID']),
      levelType: this.numeroNodo(nodo, ['levelType']),
      status: this.numeroNodo(nodo, ['status']),
      commerceID: this.valorNodo(nodo, ['commerceGuid', 'guid', 'commerceID']),
      commerceGuid: this.valorNodo(nodo, ['commerceGuid', 'guid', 'commerceID']),
      pldID: this.valorNodo(nodo, ['pldID', 'pldId', 'PLDID']),
      hijos: hijos.length ? hijos : undefined
    };
  }

  private arbolPlanoPorProfundidad(nodosApi: ArbolNodoApi[]): NodoRegistro[] {
    const raiz: NodoRegistro[] = [];
    const pilaPorProfundidad: NodoRegistro[] = [];

    nodosApi.forEach((nodoApi, index) => {
      const nodo = this.nodoRegistroDesdeApi(nodoApi, index);
      if (!nodo) return;

      const profundidad = Math.max(0, this.numeroNodo(nodoApi, ['depth']));
      const padre = profundidad > 0 ? pilaPorProfundidad[profundidad - 1] : undefined;
      if (padre) {
        padre.hijos = [...(padre.hijos ?? []), nodo];
      } else {
        raiz.push(nodo);
      }

      pilaPorProfundidad[profundidad] = nodo;
      pilaPorProfundidad.length = profundidad + 1;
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

  private nivelNodoDesdeApi(nodo: ArbolNodoApi): NivelNodo {
    const levelType = this.numeroNodo(nodo, ['levelType']);
    if (levelType === 3) return 'sub-afiliado';
    if (levelType === 4) return 'entidad';
    if (levelType === 5) return 'sucursal';
    if (levelType === 6) return 'caja';
    if (levelType === 7) return 'referenciador';

    const nivel = this.normalizarTexto(this.valorNodo(nodo, ['idAffilationLevel', 'level', 'type', 'nodeType']));
    if (nivel.includes('SUB')) return 'sub-afiliado';
    if (nivel.includes('ENTIDAD') || nivel.includes('ENTITY')) return 'entidad';
    if (nivel.includes('SUCURSAL') || nivel.includes('TERMINAL')) return 'sucursal';
    if (nivel.includes('CAJA') || nivel.includes('USER')) return 'caja';
    if (nivel.includes('REFERENCIADOR')) return 'referenciador';

    if (this.valorNodo(nodo, ['terminalUserID'])) return 'caja';
    if (this.valorNodo(nodo, ['terminalID'])) return 'sucursal';
    if (this.valorNodo(nodo, ['entityID'])) return 'entidad';
    return 'sub-afiliado';
  }

  private nivelApiARegistro(nivel: string): NivelNodo {
    const normalizado = this.normalizarTexto(nivel);
    if (normalizado === 'SUB AFILIADO') return 'sub-afiliado';
     if (normalizado === 'REFERENCIADOR') return 'referenciador';
    if (normalizado === 'ENTIDAD') return 'entidad';
    if (normalizado === 'SUCURSAL') return 'sucursal';
    if (normalizado === 'CAJA') return 'caja';
    return 'sucursal';
  }

  private nombreNivelNodo(nivel: NivelNodo): string {
    if (nivel === 'sub-afiliado') return 'Sub Afiliado';
    if (nivel === 'entidad') return 'Entidad';
    if (nivel === 'sucursal') return 'Sucursal';
    if (nivel === 'caja') return 'Caja';
    return 'Referenciador';
  }

  private buscarPrimerNodoPorNivel(nodos: NodoRegistro[], nivel: NivelNodo): NodoRegistro | undefined {
    for (const nodo of nodos) {
      if (nodo.nivel === nivel) return nodo;
      const encontrado = this.buscarPrimerNodoPorNivel(nodo.hijos ?? [], nivel);
      if (encontrado) return encontrado;
    }
    return undefined;
  }

  private abrirRutaNodo(nodos: NodoRegistro[], id: string, ruta: string[] = []): boolean {
    for (const nodo of nodos) {
      const nuevaRuta = [...ruta, nodo.id];
      if (nodo.id === id) {
        nuevaRuta.forEach(nodoId => this.nodosColapsados.delete(nodoId));
        return true;
      }
      if (this.abrirRutaNodo(nodo.hijos ?? [], id, nuevaRuta)) return true;
    }
    return false;
  }

  private pintarCuentaComercio(cuenta: Record<string, unknown>, tipoComercio: string): void {
    if (!Object.keys(cuenta).length && !this.mantenimientoActivoBff) return;
    const datosParaMostrar = <T extends Record<string, unknown>>(values: T): Partial<T> =>
      this.mantenimientoActivoBff ? values : this.valoresConContenido(values);
    if (this.mantenimientoActivoBff && tipoComercio === 'No disponible') tipoComercio = '';

    this.descripcionRegimenFiscal = this.valorCuenta(cuenta, ['fiscalRegimeDescription']);

    const direccionFiscal = this.direccionCuenta(cuenta, 'DF');
    const direccionComercial = this.direccionCuenta(cuenta, 'DC') || (this.modoContextoBff ? null : direccionFiscal);
    const contactoRepresentante = this.contactoCuenta(cuenta, 1);
    const contactoComercial = this.contactoCuenta(cuenta, 2);
    const tieneContactoComercial = Object.keys(contactoComercial).length > 0;
    const direccionRepresentante = this.direccionContactoCuenta(contactoRepresentante);
    const nombre = this.valorCuenta(cuenta, ['name', 'firstName', 'nombre', 'names']);
    const apellidoPaterno = this.valorCuenta(cuenta, ['patSurname', 'paternalSurname', 'apellidoPaterno', 'lastName']);
    const apellidoMaterno = this.valorCuenta(cuenta, ['matSurname', 'maternalSurname', 'apellidoMaterno', 'secondLastName']);
    const razonSocial = this.valorCuenta(cuenta, ['businessName', 'companyName', 'razonSocial']);
    const nombreComercial = this.valorCuenta(cuenta, ['nameCommerce', 'commercialName', 'nombreComercial']);
    const rfc = this.valorCuenta(cuenta, ['rfc', 'RFC']);
    const email = this.valorCuenta(cuenta, ['email', 'correo', 'mail']);
    const phone = this.valorCuenta(cuenta, ['phoneNumber', 'phone', 'telefono']);
    const tipoPersona = this.tipoPersonaDesdeCuenta(cuenta, rfc);

   const niveles: Record<number, string> = {
  3: 'Sub Afiliado',
  4: 'Entidad',
  5: 'Sucursal',
  6: 'Caja'
};

const nivelCuenta = this.valorCuenta(cuenta, ['nivelAfiliacion']);

const nivel = this.modoContextoBff
  ? (this.mantenimientoActivoBff ? (nivelCuenta === 'No disponible' ? '' : nivelCuenta) : (nivelCuenta || 'No disponible'))
  : (
      niveles[Number(this.valorCuenta(cuenta, [
        'idAffiliationLevel',
        'idAffilationLevel'
      ]))] || this.comercioForm.getRawValue().nivel
    );

this.tiposComercio = [
  ...new Set([
    ...(this.tiposComercioPorNivel[nivel] ?? []),
    ...(tipoComercio ? [tipoComercio] : [])
  ])
];

this.comercioForm.patchValue(
  { nivel, tipoComercio },
  { emitEvent: false }
);

    this.datosForm.patchValue(datosParaMostrar({
      actividadId: this.valorCuenta(cuenta, ['idActivity']),
      giroId: this.valorCuenta(cuenta, ['idBussinesLine']),
      tipoPersona,
      razonSocial,
      nombreComercial: this.mantenimientoActivoBff ? nombreComercial : nombreComercial || razonSocial || (this.modoContextoBff
        ? this.contextoSeleccionado.nombreComercial : this.comercioSeleccionado.nombreComercial),
      rfc,
      nombre,
      apellidoPaterno,
      apellidoMaterno,
      curp: this.valorCuenta(cuenta, ['curp', 'CURP']),
      regimenFiscal: this.regimenFiscalDesdeCuenta(this.valorCuenta(cuenta, ['fiscalRegime', 'regimenFiscal'])),
      actividad: this.valorCuenta(cuenta, ['activityDescription', 'actividad']) || (this.mantenimientoActivoBff ? '' : this.valorCuenta(cuenta, ['idActivity'])),
     giroComercial: this.valorCuentaNoCero(
  cuenta,
  this.modoContextoBff
    ? ['businessLine', 'giroComercial']
    : ['businessLine', 'giroComercial', 'giro', 'idBussinesLine']
),
      descripcionGiro: this.valorCuentaNoCero(cuenta, ['bussinesLineDescription', 'businessLineDescription', 'descripcionGiro']),
      mcc: this.valorCuentaNoCero(cuenta, ['businessActivityCode', 'mcc', 'MCC']),
      correo: email,
      telefono: phone,
      codigoPostal: this.valorDireccionCuenta(direccionFiscal, ['postalCode']),
      tipoVialidad: this.valorDireccionCuenta(direccionFiscal, ['roadType']),
      nombreVialidad: this.valorDireccionCuenta(direccionFiscal, ['roadName']),
      numeroExterior: this.valorDireccionCuenta(direccionFiscal, ['extNum']),
      numeroInterior: this.valorDireccionCuenta(direccionFiscal, ['intNum']),
      colonia: this.valorDireccionCuenta(direccionFiscal, ['district']),
      localidad: this.valorDireccionCuenta(direccionFiscal, ['location']),
      municipio: this.valorDireccionCuenta(direccionFiscal, ['municipality']),
      entidadFederativa: this.valorDireccionCuenta(direccionFiscal, ['federativeEntity']),
      locationID: this.valorDireccionCuenta(direccionFiscal, ['locationID']),
      entreCalle: this.valorDireccionCuenta(direccionFiscal, ['betweenStreet']),
      yCalle: this.valorDireccionCuenta(direccionFiscal, ['andStreet']),
      codigoPostalComercial: this.valorDireccionCuenta(direccionComercial, ['postalCode']),
      tipoVialidadComercial: this.valorDireccionCuenta(direccionComercial, ['roadType']),
      nombreVialidadComercial: this.valorDireccionCuenta(direccionComercial, ['roadName']),
      numeroExteriorComercial: this.valorDireccionCuenta(direccionComercial, ['extNum']),
      numeroInteriorComercial: this.valorDireccionCuenta(direccionComercial, ['intNum']),
      coloniaComercial: this.valorDireccionCuenta(direccionComercial, ['district']),
      localidadComercial: this.valorDireccionCuenta(direccionComercial, ['location']),
      municipioComercial: this.valorDireccionCuenta(direccionComercial, ['municipality']),
      entidadFederativaComercial: this.valorDireccionCuenta(direccionComercial, ['federativeEntity']),
      locationIDComercial: this.valorDireccionCuenta(direccionComercial, ['locationID']),
      entreCalleComercial: this.valorDireccionCuenta(direccionComercial, ['betweenStreet']),
      yCalleComercial: this.valorDireccionCuenta(direccionComercial, ['andStreet']),
      nombreRepresentante: this.valorCuenta(contactoRepresentante, ['name', 'nombre']),
      apellidoPaternoRepresentante: this.valorCuenta(contactoRepresentante, ['paternalSurname', 'apellidoPaterno']),
      apellidoMaternoRepresentante: this.valorCuenta(contactoRepresentante, ['maternalSurname', 'apellidoMaterno']),
      correoRepresentante: this.valorCuenta(contactoRepresentante, ['email', 'correo']),
      telefonoRepresentante: this.valorCuenta(contactoRepresentante, ['phoneNumber', 'telefono']),
      telefonoAdicionalRepresentante: this.valorCuenta(contactoRepresentante, ['additionaPhoneNumber', 'additionalPhoneNumber', 'telefonoAdicional']),
      calleRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['street', 'roadName', 'calle']),
      numeroExteriorRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['exteriorNumber', 'extNum', 'numeroExterior']),
      numeroInteriorRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['interiorNumber', 'intNum', 'numeroInterior']),
      codigoPostalRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['postalCode', 'codigoPostal']),
      coloniaRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['district', 'suburb', 'colonia']),
      municipioRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['municipality', 'municipio']),
      estadoRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['state', 'federativeEntity', 'estado']),
      locationIDRepresentante: this.valorDireccionRepresentanteCuenta(direccionRepresentante, ['idLocation', 'locationID']),
    }), { emitEvent: false });

    this.datosForm.patchValue({
      correoComercial: tieneContactoComercial ? this.valorCuenta(contactoComercial, ['email', 'correo']) : '',
      telefonoComercial: tieneContactoComercial ? this.valorCuenta(contactoComercial, ['phoneNumber', 'telefono']) : '',
      telefonoAdicionalComercial: tieneContactoComercial ? this.valorCuenta(contactoComercial, ['additionaPhoneNumber', 'additionalPhoneNumber', 'telefonoAdicional']) : ''
    }, { emitEvent: false });

    const opcionesDispersion: Record<string, string> = {
      NETWORK: 'en-red', OTHER_BANK: 'otros-bancos', OTHER_BANK_AND_NETWORK: 'otros-bancos-en-red'
    };
    this.liquidacionForm.controls.cuentaFueraRed.setValue(
      opcionesDispersion[this.valorCuenta(cuenta, ['dispersionAccount'])] || '', { emitEvent: false }
    );
    this.accesosRegistrados = cuenta['hasPlatformAccess'] === true;

const accesos = cuenta['platformAccess'];

this.cuentasAccesoPlataforma = Array.isArray(accesos)
  ? accesos
      .filter(acceso =>
        acceso !== null &&
        typeof acceso === 'object' &&
        !Array.isArray(acceso)
      )
      .map(acceso => ({
        profileDescription:
          typeof acceso.profileDescription === 'string'
            ? acceso.profileDescription
            : '',
        statusDescription:
          typeof acceso.statusDescription === 'string'
            ? acceso.statusDescription
            : '',
        email:
          typeof acceso.email === 'string'
            ? acceso.email
            : ''
      }))
  : [];

if (this.modoContextoBff) {
  this.accesosDisponiblesBff =
    typeof cuenta['hasPlatformAccess'] === 'boolean'
      ? cuenta['hasPlatformAccess']
      : null;
}
    if (!this.modoContextoBff) {
      this.asegurarUsuarioAccesoActivo();
      this.actualizarModoEdicionNodo(this.nodoSeleccionado);
      this.resolverActividadCuenta(cuenta);
      this.resolverGiroCuenta(cuenta);
      this.consultarLocalidadesCuenta('DF', direccionFiscal);
      this.consultarLocalidadesCuenta('DC', direccionComercial);
      this.consultarLocalidadRepresentante(direccionRepresentante);
    }

   this.contextoSeleccionado = {
  ...this.contextoSeleccionado,
  nombreComercial: nombreComercial || razonSocial || this.contextoSeleccionado.nombreComercial,
  email,
  idSirio: this.modoContextoBff
    ? this.valorCuenta(cuenta, ['idSirio'])
    : this.contextoSeleccionado.idSirio,
  rfc: rfc || this.contextoSeleccionado.rfc
};
    this.actualizarValidadoresDatos();
  }

  private actualizarIdentificadoresDesdeCuenta(cuenta: Record<string, unknown>): void {
    if (!Object.keys(cuenta).length) return;

    const commerceID = this.valorCuenta(cuenta, ['commerceGuid', 'guid', 'commerceID', 'commerceId']);
    const pldID = this.valorCuenta(cuenta, ['pldID', 'pldId', 'PLDID', 'transactionId']);
    const rfc = this.valorCuenta(cuenta, ['rfc', 'RFC']);
    const email = this.valorCuenta(cuenta, ['email', 'correo', 'mail']);
    const phone = this.valorCuenta(cuenta, ['phoneNumber', 'phone', 'telefono']);
    const nombreComercial = this.valorCuenta(cuenta, ['nameCommerce', 'commercialName', 'nombreComercial'])
      || this.valorCuenta(cuenta, ['businessName', 'companyName', 'razonSocial'])
      || this.contextoSeleccionado.nombreComercial;

    if (commerceID) this.commerceID = commerceID;
    if (pldID && pldID !== 'ND') this.pldID = pldID;
    this.actualizarIdentificadoresNodoSeleccionado(commerceID, pldID);

    this.comercioSeleccionado = {
      ...this.comercioSeleccionado,
      nombreComercial,
      rfc: rfc || this.comercioSeleccionado.rfc,
      correo: email || this.comercioSeleccionado.correo,
      telefono: phone || this.comercioSeleccionado.telefono
    };
    this.contextoSeleccionado = {
      ...this.contextoSeleccionado,
      nombreComercial,
      email,
      rfc: rfc || this.contextoSeleccionado.rfc
    };
    this.emailNotificacionMesaDigital = email || this.emailNotificacionMesaDigital;
  }

  private actualizarIdentificadoresNodoSeleccionado(commerceGuid: string, pldID: string): void {
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    if (!nodo) return;

    if (commerceGuid) {
      nodo.commerceID = commerceGuid;
      nodo.commerceGuid = commerceGuid;
    }
    if (pldID && pldID !== 'ND') {
      nodo.pldID = pldID;
    }
  }

  private registroCuentaDesdeRespuesta(respuesta: unknown): Record<string, unknown> {
    const registros = this.registrosCuentaDesdeRespuesta(respuesta);
    const registro = registros[0] ?? {};
    const contenido = registro !== respuesta && Object.keys(registro).length
      ? this.registroCuentaDesdeRespuesta(registro) : registro;
    return this.esRegistroCuenta(respuesta) ? { ...respuesta, ...contenido } : contenido;
  }

  private registrosCuentaDesdeRespuesta(respuesta: unknown): Array<Record<string, unknown>> {
    if (Array.isArray(respuesta)) return respuesta.filter(this.esRegistroCuenta);
    if (!this.esRegistroCuenta(respuesta)) return [];

    const data = respuesta as Record<string, unknown>;
    for (const llave of ['entityInfo', 'data', 'account', 'result', 'commerce', 'customer']) {
      const valor = data[llave];
      if (Array.isArray(valor)) return valor.filter(this.esRegistroCuenta);
      if (this.esRegistroCuenta(valor)) return [valor];
    }

    return [data];
  }

  private valorCuenta(registro: Record<string, unknown>, llaves: string[]): string {
    for (const llave of llaves) {
      const valor = registro[llave];
      if (valor !== undefined && valor !== null && String(valor).trim()) return String(valor).trim();
    }

    // El DTO autorizado es plano: un dato ausente no se toma de otro contacto.
    if (this.mantenimientoActivoBff) return '';

    for (const valor of Object.values(registro)) {
      if (this.esRegistroCuenta(valor)) {
        const encontrado = this.valorCuenta(valor, llaves);
        if (encontrado) return encontrado;
      }
    }

    return '';
  }

  private valorCuentaNoCero(registro: Record<string, unknown>, llaves: string[]): string {
    const valor = this.valorCuenta(registro, llaves);
    if (this.mantenimientoActivoBff) return valor;
    return valor && valor !== '0' ? valor : '';
  }

  private contactoCuenta(registro: Record<string, unknown>, type: 1 | 2): Record<string, unknown> {
    const contactos = this.listaContactosCuenta(registro);
    return contactos.find(contacto => Number(contacto['type']) === type) ?? {};
  }

  private listaContactosCuenta(registro: Record<string, unknown>): Array<Record<string, unknown>> {
    const contacts = registro['contacts'];
    if (Array.isArray(contacts)) return contacts.filter(this.esRegistroCuenta);

    for (const valor of Object.values(registro)) {
      if (this.esRegistroCuenta(valor)) {
        const encontrados = this.listaContactosCuenta(valor);
        if (encontrados.length) return encontrados;
      }
    }

    return [];
  }

  private direccionContactoCuenta(contacto: Record<string, unknown>): Record<string, unknown> | null {
    const address = contacto['address'];
    return this.esRegistroCuenta(address) ? address : null;
  }

  private direccionCuenta(registro: Record<string, unknown>, addressType: 'DF' | 'DC'): Record<string, unknown> | null {
    const direcciones = this.listaDireccionesCuenta(registro);
    const encontrada = direcciones.find(direccion => this.normalizarTexto(String(direccion['addressType'] ?? '')) === addressType);
    return encontrada ?? null;
  }

  private listaDireccionesCuenta(registro: Record<string, unknown>): Array<Record<string, unknown>> {
    const commerceAddress = registro['commerceAddress'];
    if (Array.isArray(commerceAddress)) return commerceAddress.filter(this.esRegistroCuenta);

    for (const valor of Object.values(registro)) {
      if (this.esRegistroCuenta(valor)) {
        const direcciones = this.listaDireccionesCuenta(valor);
        if (direcciones.length) return direcciones;
      }
    }

    return [];
  }

  private valorDireccionCuenta(registro: Record<string, unknown> | null, llaves: string[]): string {
    return registro ? this.valorCuenta(registro, llaves) : '';
  }

  private valorDireccionRepresentanteCuenta(registro: Record<string, unknown> | null, llaves: string[]): string {
    return registro ? this.valorCuenta(registro, llaves) : '';
  }

  private completarDatosConsultados(valores: Record<string, string>): void {
    for (const [campo, valor] of Object.entries(valores)) {
      const control = this.datosForm.get(campo);
      if (!control) continue;
      if (this.editandoDatosNodo && control.value !== this.datosAntesEdicion[campo]) continue;
      control.setValue(valor, { emitEvent: false });
      if (this.editandoDatosNodo) this.datosAntesEdicion[campo] = valor;
    }
  }

  private resolverActividadCuenta(cuenta: Record<string, unknown>): void {
    if (this.modoContextoBff) return;
    const descripcion = this.valorCuenta(cuenta, ['activityDescription', 'actividad']);
    if (descripcion) {
      this.completarDatosConsultados({ actividad: descripcion });
      return;
    }

    const idActivity = this.valorCuenta(cuenta, ['idActivity']);
    if (!idActivity) return;

    const consulta = this.consultaCuentaActual;
    this.actividadesService.getActividades().subscribe({
      next: actividades => {
        if (consulta !== this.consultaCuentaActual) return;
        const actividad = actividades.find(item => this.idActividad(item) === idActivity);
        this.completarDatosConsultados({
          actividad: this.descripcionActividad(actividad) || idActivity
        });
      }
    });
  }

  private resolverGiroCuenta(cuenta: Record<string, unknown>): void {
    if (this.modoContextoBff) return;
    const familia = this.valorCuentaNoCero(cuenta, ['businessLine', 'giroComercial', 'giro']);
    const descripcion = this.valorCuentaNoCero(cuenta, ['bussinesLineDescription', 'businessLineDescription', 'descripcionGiro']);
    const mcc = this.valorCuentaNoCero(cuenta, ['businessActivityCode', 'mcc', 'MCC']);
    const idGiro = this.valorCuentaNoCero(cuenta, ['idBussinesLine']);

    if (familia || descripcion || mcc) {
      this.completarDatosConsultados({
        giroComercial: familia,
        descripcionGiro: descripcion,
        mcc
      });
      return;
    }

    if (!idGiro) return;

    const consulta = this.consultaCuentaActual;
    this.preRegistroService.getGirosByFamily(idGiro).subscribe({
      next: respuesta => {
        if (consulta !== this.consultaCuentaActual) return;
        const giro = this.girosDesdeRespuesta(respuesta).find(item => this.valorCuenta(item, ['idGiro', 'id', 'mcc', 'MCC']) === idGiro);
        if (!giro) return;

        this.completarDatosConsultados({
          giroComercial: this.valorCuenta(giro, ['familia', 'family', 'giro', 'giroComercial', 'name', 'nombre']),
          descripcionGiro: this.valorCuenta(giro, ['descripcion', 'description', 'desGiro', 'actividad', 'activity', 'label', 'nombreGiro']),
          mcc: this.valorCuenta(giro, ['mcc', 'MCC', 'codigoMcc', 'codigoMCC', 'idGiro', 'id', 'code', 'codigo'])
        });
      }
    });
  }

  private girosDesdeRespuesta(respuesta: unknown): GiroComercial[] {
    if (Array.isArray(respuesta)) return respuesta as GiroComercial[];
    if (!respuesta || typeof respuesta !== 'object') return [];

    const body = respuesta as Record<string, unknown>;
    for (const key of ['rows', 'data', 'giros', 'catGiroResponse', 'result', 'response', 'items', 'list', 'content']) {
      const value = body[key];
      if (Array.isArray(value)) return value as GiroComercial[];
      const nested = this.girosDesdeRespuesta(value);
      if (nested.length) return nested;
    }

    return ['familia', 'family', 'giro', 'descripcion', 'description', 'mcc', 'MCC'].some(key => body[key] !== undefined)
      ? [body as GiroComercial]
      : [];
  }

  private idActividad(actividad: Actividad | undefined): string {
    if (!actividad) return '';
    return this.valorCuenta(actividad, ['idcat_actividades', 'idActivity', 'id', 'code']);
  }

  private descripcionActividad(actividad: Actividad | undefined): string {
    if (!actividad) return '';
    return this.valorCuenta(actividad, ['descripcion', 'description', 'actividad', 'activity', 'nombre', 'name', 'label']);
  }

  private limpiarBusquedaPostalFiscal(): void {
    this.consultaPostalFiscal?.unsubscribe();
    this.consultaPostalFiscal = undefined;
    this.localidadesFiscal = [];
    this.cargandoLocalidadesFiscal = false;
    this.codigoPostalFiscalEditado = false;
  }


private limpiarBusquedaPostalAdicional(tipo: 'DC' | 'REP'): void {
  if (tipo === 'DC') {
    this.consultaPostalComercial?.unsubscribe();
    this.consultaPostalComercial = undefined;
    this.localidadesComercial = [];
    this.cargandoLocalidadesComercial = false;
    this.codigoPostalComercialEditado = false;
    return;
  }

  this.consultaPostalRepresentante?.unsubscribe();
  this.consultaPostalRepresentante = undefined;
  this.localidadesRepresentante = [];
  this.cargandoLocalidadesRepresentante = false;
  this.codigoPostalRepresentanteEditado = false;
}

private limpiarBusquedasPostales(): void {
  this.limpiarBusquedaPostalFiscal();
  this.limpiarBusquedaPostalAdicional('DC');
  this.limpiarBusquedaPostalAdicional('REP');
}


  private nombreLocalidadFiscal(localidad: CodigoPostalLocalizacion): string {
    // Same contract as the administrative BFF: district and location are colonia.
    return this.coloniaLocalidad(localidad);
  }

  private confirmarCambiosCuentaBff(cambios: Record<string, unknown>, recibidos: Record<string, unknown>): void {
    const confirmado = Object.entries(cambios).every(([campo, valor]) => recibidos[campo] === valor);
    this.mensajeActualizacionDatos = confirmado ? 'Datos actualizados correctamente.'
      : 'No fue posible confirmar todos los cambios. Se muestran los datos devueltos por el servicio.';
    if (confirmado) {
      this.cambiosNoConfirmados = null;
      this.mostrarModalRegistro('success', 'Actualización exitosa', 'Se actualizó de forma correcta.');
    }
  }

  private localidadesFiscalValidas(rows: CodigoPostalLocalizacion[], cp: string): CodigoPostalLocalizacion[] {
    return rows.filter(row => {
      const ids = [row.idLocalidad, row.locationID].filter(value => value != null);
      const validos = ids.length > 0 && ids.every(value =>
        (typeof value === 'string' || (typeof value === 'number' && Number.isSafeInteger(value)))
        && /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(String(value))
        && !/^(?:0+|null|undefined|NaN|Infinity)$/i.test(String(value))
        && String(value) === String(ids[0]));
      const coherentes = (keys: string[]) => {
        const values = keys.filter(key => row[key] != null).map(key => row[key]);
        return values.length > 0 && values.every(value => typeof value === 'string' && !!value.trim()
          && value.length <= 4096 && !/[\u0000-\u001f\u007f]/.test(value) && value.trim() === String(values[0]).trim());
      };
      return validos && coherentes(['colonia', 'district']) && coherentes(['municipio', 'municipality'])
        && coherentes(['estado', 'federativeEntity'])
        && [row.codPostal, row.postalCode].every(value => value == null || String(value) === cp);
    }).map(row => ({ ...row, idLocalidad: this.idLocalidad(row), colonia: this.coloniaLocalidad(row).trim(),
      municipio: this.municipioLocalidad(row).trim(), estado: this.estadoLocalidad(row).trim() }));
  }

  private localidadesDomicilio(tipo: DomicilioInterno): CodigoPostalLocalizacion[] {
    return tipo === 'DF' ? this.localidadesFiscal : tipo === 'DC' ? this.localidadesComercial : this.localidadesRepresentante;
  }

  private postalEditado(tipo: DomicilioInterno): boolean {
    return tipo === 'DF' ? this.codigoPostalFiscalEditado : tipo === 'DC' ? this.codigoPostalComercialEditado : this.codigoPostalRepresentanteEditado;
  }

  private postalCargando(tipo: DomicilioInterno): boolean {
    return tipo === 'DF' ? this.cargandoLocalidadesFiscal : tipo === 'DC' ? this.cargandoLocalidadesComercial : this.cargandoLocalidadesRepresentante;
  }

  private establecerCargaPostal(tipo: DomicilioInterno, valor: boolean): void {
    if (tipo === 'DF') this.cargandoLocalidadesFiscal = valor;
    else if (tipo === 'DC') this.cargandoLocalidadesComercial = valor;
    else this.cargandoLocalidadesRepresentante = valor;
  }

  private coincideGeografia(tipo: DomicilioInterno, datos: Record<string, unknown>, row: CodigoPostalLocalizacion): boolean {
    const geo = GEOGRAFIA_DOMICILIOS[tipo];
    return datos[geo.colonia] === this.coloniaLocalidad(row)
      && datos[geo.municipio] === this.municipioLocalidad(row)
      && datos[geo.estado] === this.estadoLocalidad(row)
      && (!('localidad' in geo) || datos[geo.localidad] === this.coloniaLocalidad(row));
  }

  private cargarLocalidadesRegistradas(cambiosEsperados?: Record<string, unknown>): void {
    // Evidencia independiente del formulario editable y del payload enviado.
    const recibidos: Record<string, unknown> = { ...this.datosForm.getRawValue() };
    for (const geo of Object.values(GEOGRAFIA_DOMICILIOS)) {
      recibidos[geo.id] = '';
      this.datosForm.get(geo.id)?.setValue('', { emitEvent: false });
      this.datosAntesEdicion[geo.id] = '';
    }
    const pendientes = new Set<DomicilioInterno>((['DF', 'DC', 'REP'] as const).filter(tipo => {
      const geo = GEOGRAFIA_DOMICILIOS[tipo];
      return this.puedeEditarDatosNodo && this.camposEdicionBff.includes(geo.id)
        && /^\d{5}$/.test(String(recibidos[geo.cp] || ''));
    }));
    const consulta = this.consultaCuentaActual;
    const nodo = this.nodoSeleccionado;
    const ref = this.contextoBff?.commerce.ref;
    const vigente = () => consulta === this.consultaCuentaActual && nodo === this.nodoSeleccionado
      && ref === this.contextoBff?.commerce.ref;
    const confirmar = () => {
      if (cambiosEsperados && pendientes.size === 0 && vigente()) this.confirmarCambiosCuentaBff(cambiosEsperados, recibidos);
    };
    confirmar();
    for (const tipo of [...pendientes]) {
      const geo = GEOGRAFIA_DOMICILIOS[tipo];
      const cp = String(recibidos[geo.cp]);
      const capturaVigente = () => vigente() && !this.postalEditado(tipo)
        && this.datosForm.get(geo.cp)?.value === cp;
      this.establecerCargaPostal(tipo, true);
      const suscripcion = this.localidadesService.obtenerPorCodigoPostal(cp).pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: rows => {
            if (!capturaVigente()) return;
            this.establecerCargaPostal(tipo, false);
            const localidades = this.localidadesFiscalValidas(rows, cp);
            if (tipo === 'DF') this.localidadesFiscal = localidades;
            else if (tipo === 'DC') this.localidadesComercial = localidades;
            else this.localidadesRepresentante = localidades;
            const matches = localidades.filter(row => this.coincideGeografia(tipo, recibidos, row));
            if (matches.length === 1 && localidades.filter(row => this.idLocalidad(row) === this.idLocalidad(matches[0])).length === 1) {
              const id = this.idLocalidad(matches[0]);
              recibidos[geo.id] = id;
              this.datosForm.get(geo.id)?.setValue(id, { emitEvent: false });
              this.datosAntesEdicion[geo.id] = id;
            }
            pendientes.delete(tipo);
            confirmar();
          },
          error: () => {
            if (!capturaVigente()) return;
            this.establecerCargaPostal(tipo, false);
            // La consulta inicial opcional no bloquea cambios de calle o teléfono.
            pendientes.delete(tipo);
            confirmar();
          }
        });
      if (tipo === 'DF') this.consultaPostalFiscal = suscripcion;
      else if (tipo === 'DC') this.consultaPostalComercial = suscripcion;
      else this.consultaPostalRepresentante = suscripcion;
    }
  }

  private buscarCodigoPostalFiscalInterno(cp: string): void {
    const control = this.datosForm.controls.codigoPostal;
    if (!this.modoContextoBff || !this.editandoDatosNodo || !this.puedeEditarDatosNodo || control.disabled || this.guardandoDatosNodo) return;
    this.limpiarBusquedaPostalFiscal();
    this.codigoPostalFiscalEditado = true;
    this.pintarLocalidadFiscal(null);
    const errorPostal = (mensaje: string) => {
      control.setErrors({ ...control.errors, codigoPostalServicio: mensaje });
      control.markAsTouched();
    };
    if (!/^\d{5}$/.test(cp)) {
      errorPostal('Ingresa un código postal de cinco dígitos.');
      return;
    }
    const consulta = this.consultaCuentaActual;
    const nodo = this.nodoSeleccionado;
    const ref = this.contextoBff?.commerce.ref;
    const vigente = () => consulta === this.consultaCuentaActual && nodo === this.nodoSeleccionado
      && ref === this.contextoBff?.commerce.ref && control.value === cp && this.editandoDatosNodo && this.puedeEditarDatosNodo;
    this.cargandoLocalidadesFiscal = true;
    this.consultaPostalFiscal = this.localidadesService.obtenerPorCodigoPostal(cp).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: respuesta => {
        if (!vigente()) return;
        this.cargandoLocalidadesFiscal = false;
        this.localidadesFiscal = this.localidadesFiscalValidas(respuesta, cp);
        const primera = this.localidadesFiscal[0];
        if (!primera) {
          errorPostal('No se encontraron colonias para este código postal.');
          return;
        }
        // Populate all descriptions only after an explicit selection.
      },
      error: () => {
        if (!vigente()) return;
        this.cargandoLocalidadesFiscal = false;
        errorPostal('No fue posible consultar el código postal. Vuelve a ingresarlo para reintentar.');
      }
    });
  }


private pintarLocalidadRepresentante(
  localidad: CodigoPostalLocalizacion | null
): void {
  this.datosForm.patchValue({
    coloniaRepresentante: localidad
      ? this.coloniaLocalidad(localidad) : '',
    municipioRepresentante: localidad
      ? this.municipioLocalidad(localidad) : '',
    estadoRepresentante: localidad
      ? this.estadoLocalidad(localidad) : '',
    locationIDRepresentante: localidad
      ? this.idLocalidad(localidad) : ''
  }, { emitEvent: false });
}

private buscarCodigoPostalAdicionalInterno(
  cp: string,
  tipo: 'DC' | 'REP'
): void {
  const comercial = tipo === 'DC';

  const control = comercial
    ? this.datosForm.controls.codigoPostalComercial
    : this.datosForm.controls.codigoPostalRepresentante;

  if (
    !this.modoContextoBff ||
    !this.editandoDatosNodo ||
    !this.puedeEditarDatosNodo ||
    control.disabled ||
    this.guardandoDatosNodo
  ) return;

  this.limpiarBusquedaPostalAdicional(tipo);

  if (comercial) {
    this.codigoPostalComercialEditado = true;
    this.pintarLocalidadComercial(null);
  } else {
    this.codigoPostalRepresentanteEditado = true;
    this.pintarLocalidadRepresentante(null);
  }

  const errorPostal = (mensaje: string) => {
    control.setErrors({
      ...control.errors,
      codigoPostalServicio: mensaje
    });
    control.markAsTouched();
  };

  if (!/^\d{5}$/.test(cp)) {
    errorPostal('Ingresa un código postal de cinco dígitos.');
    return;
  }

  const consulta = this.consultaCuentaActual;
  const nodo = this.nodoSeleccionado;
  const ref = this.contextoBff?.commerce.ref;

  const vigente = () =>
    consulta === this.consultaCuentaActual &&
    nodo === this.nodoSeleccionado &&
    ref === this.contextoBff?.commerce.ref &&
    control.value === cp &&
    this.editandoDatosNodo &&
    this.puedeEditarDatosNodo;

  const cargando = (valor: boolean) => {
    if (comercial) {
      this.cargandoLocalidadesComercial = valor;
    } else {
      this.cargandoLocalidadesRepresentante = valor;
    }
  };

  cargando(true);

  const suscripcion = this.localidadesService
    .obtenerPorCodigoPostal(cp)
    .pipe(takeUntilDestroyed(this.destroyRef))
    .subscribe({
      next: respuesta => {
        if (!vigente()) return;

        cargando(false);

        const localidades =
          this.localidadesFiscalValidas(respuesta, cp);

        if (comercial) {
          this.localidadesComercial = localidades;
        } else {
          this.localidadesRepresentante = localidades;
        }

        if (!localidades.length) {
          errorPostal(
            'No se encontraron colonias para este código postal.'
          );
        }
      },
      error: () => {
        if (!vigente()) return;

        cargando(false);

        errorPostal(
          'No fue posible consultar el código postal. Vuelve a ingresarlo para reintentar.'
        );
      }
    });

  if (comercial) {
    this.consultaPostalComercial = suscripcion;
  } else {
    this.consultaPostalRepresentante = suscripcion;
  }
}


  private consultarLocalidadRepresentante(direccion: Record<string, unknown> | null): void {
    if (this.modoContextoBff) return;
    this.localidadesRepresentante = [];
    this.cargandoLocalidadesRepresentante = false;
    const codigoPostal = this.valorDireccionRepresentanteCuenta(direccion, ['postalCode', 'codigoPostal']);
    const locationID = this.valorDireccionRepresentanteCuenta(direccion, ['idLocation', 'locationID']);
    if (!codigoPostal || !locationID) return;

    const consulta = this.consultaCuentaActual;
    this.cargandoLocalidadesRepresentante = true;
    this.localidadesService.obtenerPorCodigoPostal(codigoPostal).subscribe({
      next: localidades => {
        if (consulta !== this.consultaCuentaActual) return;
        this.cargandoLocalidadesRepresentante = false;
        this.localidadesRepresentante = localidades;
        const localidad = this.localidadPorId(localidades, locationID);
        if (!localidad || this.datosForm.controls.locationIDRepresentante.value !== locationID) return;
        this.completarDatosConsultados({
          coloniaRepresentante: this.coloniaLocalidad(localidad),
          municipioRepresentante: this.municipioLocalidad(localidad),
          estadoRepresentante: this.estadoLocalidad(localidad)
        });
      },
      error: () => {
        if (consulta !== this.consultaCuentaActual) return;
        this.cargandoLocalidadesRepresentante = false;
      }
    });
  }

  private consultarLocalidadesCuenta(addressType: 'DF' | 'DC', direccion: Record<string, unknown> | null): void {
    if (this.modoContextoBff) return;
    const codigoPostal = this.valorDireccionCuenta(direccion, ['postalCode']);
    const locationID = this.valorDireccionCuenta(direccion, ['locationID']);
    if (!codigoPostal || codigoPostal.length > 10) return;

    if (addressType === 'DF') this.cargandoLocalidadesFiscal = true;
    if (addressType === 'DC') this.cargandoLocalidadesComercial = true;

    const consulta = this.consultaCuentaActual;
    this.localidadesService.obtenerPorCodigoPostal(codigoPostal).subscribe({
      next: localidades => {
        if (consulta !== this.consultaCuentaActual) return;
        const localidad = this.localidadPorId(localidades, locationID);
        if (addressType === 'DF') {
          this.localidadesFiscal = localidades;
          this.cargandoLocalidadesFiscal = false;
          if (!this.editandoDatosNodo) this.pintarLocalidadFiscal(localidad, direccion);
          return;
        }

        this.localidadesComercial = localidades;
        this.cargandoLocalidadesComercial = false;
        if (!this.editandoDatosNodo) this.pintarLocalidadComercial(localidad, direccion);
      },
      error: error => {
        const mensaje = error?.error?.error?.message || error?.error?.message;
        const control = this.datosForm.controls[addressType === 'DF' ? 'codigoPostal' : 'codigoPostalComercial'];
        if (typeof mensaje === 'string' && control.value.trim() === codigoPostal) {
          control.setErrors({ ...control.errors, codigoPostalServicio: mensaje });
          control.markAsTouched();
        }
        if (addressType === 'DF') {
          this.localidadesFiscal = [];
          this.cargandoLocalidadesFiscal = false;
        }
        if (addressType === 'DC') {
          this.localidadesComercial = [];
          this.cargandoLocalidadesComercial = false;
        }
      }
    });
  }

  seleccionarLocalidad(idLocalidad: string, addressType: 'DF' | 'DC' | 'REP'): void {
    const localidades = addressType === 'DF'
      ? this.localidadesFiscal
      : addressType === 'DC'
        ? this.localidadesComercial
        : this.localidadesRepresentante;

if (this.modoContextoBff) {
  if (
    !this.editandoDatosNodo ||
    !this.puedeEditarDatosNodo ||
    this.guardandoDatosNodo
  ) return;

  const matches = localidades.filter(
    row => this.idLocalidad(row) === idLocalidad
  );

  const localidad = matches.length === 1
    ? matches[0]
    : null;

  if (addressType === 'DF') {
    this.codigoPostalFiscalEditado = true;
    this.pintarLocalidadFiscal(localidad);
    return;
  }

  if (addressType === 'DC') {
    this.codigoPostalComercialEditado = true;
    this.pintarLocalidadComercial(localidad);
    return;
  }

  this.codigoPostalRepresentanteEditado = true;
  this.pintarLocalidadRepresentante(localidad);
  return;
}

    const localidad = this.localidadPorId(localidades, idLocalidad);
    if (!localidad) return;

    if (addressType === 'DF') {
      this.pintarLocalidadFiscal(localidad);
      return;
    }

    if (addressType === 'DC') {
      this.pintarLocalidadComercial(localidad);
      return;
    }

    this.datosForm.patchValue({
      coloniaRepresentante: this.coloniaLocalidad(localidad),
      municipioRepresentante: this.municipioLocalidad(localidad),
      estadoRepresentante: this.estadoLocalidad(localidad),
      locationIDRepresentante: this.idLocalidad(localidad),
    });
  }

  private pintarLocalidadFiscal(localidad: CodigoPostalLocalizacion | null, respaldo?: Record<string, unknown> | null): void {
    this.datosForm.patchValue({
      colonia: localidad ? this.coloniaLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['district']),
      localidad: localidad ? (this.modoContextoBff ? this.nombreLocalidadFiscal(localidad) : this.coloniaLocalidad(localidad)) : this.valorDireccionCuenta(respaldo ?? null, ['location']),
      municipio: localidad ? this.municipioLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['municipality']),
      entidadFederativa: localidad ? this.estadoLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['federativeEntity']),
      locationID: localidad ? this.idLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['locationID']),
    }, { emitEvent: false });
  }

  private pintarLocalidadComercial(localidad: CodigoPostalLocalizacion | null, respaldo?: Record<string, unknown> | null): void {
    this.datosForm.patchValue({
      coloniaComercial: localidad ? this.coloniaLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['district']),
      localidadComercial: localidad ? this.coloniaLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['location']),
      municipioComercial: localidad ? this.municipioLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['municipality']),
      entidadFederativaComercial: localidad ? this.estadoLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['federativeEntity']),
      locationIDComercial: localidad ? this.idLocalidad(localidad) : this.valorDireccionCuenta(respaldo ?? null, ['locationID']),
    }, { emitEvent: false });
  }

  private localidadPorId(localidades: CodigoPostalLocalizacion[], locationID: string): CodigoPostalLocalizacion | null {
    return localidades.find(localidad => this.idLocalidad(localidad) === locationID) ?? null;
  }

  private idLocalidad(localidad: CodigoPostalLocalizacion): string {
    return String(localidad.idLocalidad ?? localidad.locationID ?? '');
  }

  private coloniaLocalidad(localidad: CodigoPostalLocalizacion): string {
    return String(localidad.colonia ?? localidad.district ?? '');
  }

  private municipioLocalidad(localidad: CodigoPostalLocalizacion): string {
    return String(localidad.municipio ?? localidad.municipality ?? '');
  }

  private estadoLocalidad(localidad: CodigoPostalLocalizacion): string {
    return String(localidad.estado ?? localidad.federativeEntity ?? '');
  }

  private tipoPersonaDesdeCuenta(registro: Record<string, unknown>, rfc: string): string {
    const valor = this.normalizarTexto(this.valorCuenta(registro, ['personType', 'tipoPersona', 'typePerson']));
    if (['PF', 'FISICA', 'FÍSICA', 'PERSONA FISICA', 'PERSONA FÍSICA'].includes(valor)) return 'PF';
    if (['PM', 'MORAL', 'PERSONA MORAL'].includes(valor)) return 'PM';
    if (this.mantenimientoActivoBff) return '';
    return rfc.length === 12 ? 'PM' : rfc.length === 13 ? 'PF' : '';
  }

  private regimenFiscalDesdeCuenta(valor: string): string {
    const codigo = valor.trim();
    if (!codigo) return '';

    return this.regimenesFiscales.find(regimen => regimen.startsWith(`${codigo} `) || regimen.startsWith(`${codigo} -`))
      ?? codigo;
  }

  private esRegistroCuenta(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  cambiarEntidades(cambio: number): void {
    this.guardarCapturaNodoActual();
    const totalAnterior = this.entidades;
    this.entidades = Math.max(1, this.entidades + cambio);
    if (cambio > 0 && this.entidades > totalAnterior) {
      const entidadId = `entidad-${this.entidades}`;
      const sucursalId = `${entidadId}-sucursal-1`;
      this.sucursalesPorEntidad[entidadId] = 1;
      this.cajasPorSucursal[sucursalId] = 1;
      this.nodosNuevos.add(entidadId);
      this.nodosNuevos.add(sucursalId);
      this.nodosNuevos.add(`${sucursalId}-caja-1`);
      this.abrirPadres(entidadId);
      this.seleccionarNodoPorId(entidadId);
      return;
    }
    this.seleccionarNodoPorId(this.buscarNodo(this.arbol, this.nodoSeleccionado)?.id ?? 'entidad-1');
  }

  cambiarReferenciadores(cambio: number): void {
    this.guardarCapturaNodoActual();
    const totalAnterior = this.referenciadores;
    this.referenciadores = Math.max(0, this.referenciadores + cambio);
    if (cambio > 0 && this.referenciadores > totalAnterior) {
      const referenciadorId = `referenciador-${this.referenciadores}`;
      this.nodosNuevos.add(referenciadorId);
      this.abrirPadres(referenciadorId);
      this.seleccionarNodoPorId(referenciadorId);
      return;
    }
    this.seleccionarNodoPorId(this.buscarNodo(this.arbol, this.nodoSeleccionado)?.id ?? 'sub-afiliado-1');
  }

  cambiarSucursales(entidadId: string, cambio: number): void {
    this.guardarCapturaNodoActual();
    const totalAnterior = this.sucursalesPorEntidad[entidadId] ?? 1;
    this.sucursalesPorEntidad[entidadId] = Math.max(1, totalAnterior + cambio);
    if (cambio > 0 && this.sucursalesPorEntidad[entidadId] > totalAnterior) {
      const sucursalId = `${entidadId}-sucursal-${this.sucursalesPorEntidad[entidadId]}`;
      this.cajasPorSucursal[sucursalId] = 1;
      this.nodosNuevos.add(sucursalId);
      this.nodosNuevos.add(`${sucursalId}-caja-1`);
      this.abrirPadres(sucursalId);
      this.seleccionarNodoPorId(sucursalId);
      return;
    }
    this.seleccionarNodoPorId(this.buscarNodo(this.arbol, this.nodoSeleccionado)?.id ?? entidadId);
  }

  cambiarCajas(sucursalId: string, cambio: number): void {
    this.guardarCapturaNodoActual();
    const totalAnterior = this.cajasPorSucursal[sucursalId] ?? 1;
    this.cajasPorSucursal[sucursalId] = Math.max(1, totalAnterior + cambio);
    if (cambio > 0 && this.cajasPorSucursal[sucursalId] > totalAnterior) {
      const cajaId = `${sucursalId}-caja-${this.cajasPorSucursal[sucursalId]}`;
      this.nodosNuevos.add(cajaId);
      this.abrirPadres(cajaId);
      this.seleccionarNodoPorId(cajaId);
      return;
    }
    this.seleccionarNodoPorId(this.buscarNodo(this.arbol, this.nodoSeleccionado)?.id ?? sucursalId);
  }

  seleccionarNodo(nodo: NodoRegistro): void {
    if (this.enviandoCredenciales) return;
    if (this.modoContextoBff) {
      if (this.renovandoContextoBff || this.contextoIrrecuperable || this.guardandoRevisionDocumentos || this.registrandoCliente) return;
      const seleccionado = this.buscarNodo(this.arbolServicio, nodo.id);
      if (!seleccionado) return;
      this.limpiarDetalleBff();
      this.nodoSeleccionado = seleccionado.id;

   const nivel = seleccionado.nivel === 'sub-afiliado' ? 'Sub Afiliado'
  : seleccionado.nivel === 'referenciador' ? 'Referenciador'
  : seleccionado.nivel === 'entidad' ? 'Entidad'
  : seleccionado.nivel === 'sucursal' ? 'Sucursal'
  : 'Caja';

     this.contextoSeleccionado = {
  idComercio: seleccionado.id,
  idSirio: '',
  email: '',
  nivel,
        nombreComercial: seleccionado.nombre, rfc: '' };
      this.comercioForm.patchValue({ nivel }, { emitEvent: false });
      this.abrirRutaNodo(this.arbolServicio, seleccionado.id);
      this.consultarCuentaComercio();
      this.consultarResultadoSiprelad();
      this.consultarDocumentosProspecto();
      return;
    }
    if (this.guardandoDatosNodo || this.registroFinal?.guardando || this.registroFinal?.guardandoLiquidacion || this.registroFinal?.validandoArchivos) return;
    if (this.editandoDatosNodo) this.cancelarEdicionDatosNodo();
    this.guardarCapturaNodoActual();
    this.mensajeCargaDocumento = '';
    this.editandoDatosNodo = false;
    this.cuentaNodoActual = null;
    this.mensajeActualizacionDatos = '';
    this.nodoSeleccionado = nodo.id;
    const nivel = nodo.nivel === 'sub-afiliado' ? 'Sub Afiliado' : nodo.nivel === 'referenciador' ? 'Referenciador' : nodo.nivel === 'entidad' ? 'Entidad' : nodo.nivel === 'sucursal' ? 'Sucursal' : 'Caja';
    const tipo = nivel === 'Caja' ? 'Cuenta Terminal' : nivel === 'Entidad' ? 'Empresa Grupo' : nivel === 'Sub Afiliado' ? 'Empresa Holding' : nivel === 'Referenciador' ? '' : 'Sucursales de Grupo';
    this.tiposComercio = this.tiposComercioPorNivel[nivel] ?? [];
    if (['Referenciador', 'Comisionista'].includes(nivel)) {
      this.comercioForm.controls.tipoComercio.clearValidators();
    } else {
      this.comercioForm.controls.tipoComercio.setValidators([Validators.required]);
    }
    this.comercioForm.controls.tipoComercio.updateValueAndValidity({ emitEvent: false });
    this.comercioForm.patchValue({ nivel, tipoComercio: this.nodeIDEdicion ? '' : tipo }, { emitEvent: false });
    const registro = this.registroFakePorNodo(nodo.id);
    const esNodoEditado = !!this.nodeIDEdicion && nodo.id === this.nodeIDEdicion;
    const idComercio = nodo.idSirio || (esNodoEditado ? this.comercioSeleccionado.idComercio : nodo.id);
    const nombreComercial = esNodoEditado ? this.comercioSeleccionado.nombreComercial : registro.nombreComercial || nodo.nombre;
    if (this.nodeIDEdicion) {
      this.comercioSeleccionado = {
        ...this.comercioSeleccionado,
        idComercio,
        nivel,
        nombreComercial,
        rfc: esNodoEditado ? this.comercioSeleccionado.rfc : ''
      };
      this.commerceID = nodo.commerceID || '';
      this.pldID = nodo.pldID && nodo.pldID !== 'ND' ? nodo.pldID : this.pldPorNodo[nodo.id] || '';
      this.documentosProspecto = [];
      this.cargandoDocumentosProspecto = false;
      this.errorDocumentosProspecto = '';
      this.accesosRegistrados = false;
      this.cuentasAccesoPlataforma = [];
      this.resultadosSiprelad = [];
      this.resultadoSiprelad = 'Consultando resultado en listas SIPRELAD...';
    }
    this.contextoSeleccionado = {
  idComercio,
  idSirio: '',
  email: '',
  nivel,
  nombreComercial,
  rfc: esNodoEditado ? this.comercioSeleccionado.rfc : registro.rfc || ''
};
    this.cargarCapturaNodo(nodo.id);
    if (this.nodeIDEdicion) {
      this.consultarResultadoSiprelad();
      this.consultarCuentaComercio(idComercio);
      this.precargarDocumentosRuta(nodo.id);
    }
    this.asegurarUsuarioAccesoActivo();
    this.actualizarValidadoresAccesosRegistro();
    this.seccionAbierta = this.resolverSeccionVisible(this.seccionAbierta ?? 'comercio');
    this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta ?? 'comercio');
  }

  alternarNodo(id: string): void {
    this.nodosColapsados.has(id) ? this.nodosColapsados.delete(id) : this.nodosColapsados.add(id);
  }

  nodoExpandido(id: string): boolean { return !this.nodosColapsados.has(id); }
  esNodoSeleccionado(nodo: NodoRegistro): boolean { return this.nodoSeleccionado === nodo.id; }
  etiquetaNodo(nodo: NodoRegistro): string {
    return `${this.nombreNivelNodo(nodo.nivel)} - ${nodo.nombre}`;
  }
  iconoNodo(nivel: NivelNodo): string {
    if (nivel === 'caja') return 'fa-cash-register';
    if (nivel === 'referenciador') return 'fa-user-tag';
    return 'fa-folder';
  }
  alternarSeccion(id: SeccionRegistro['id']): void {
    this.seccionAbierta = this.seccionAbierta === id ? null : id;
    if (this.seccionAbierta) this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta);
  }

  actualizarSeccionFinal(id: 'liquidacion' | 'accesos' | null): void {
    this.seccionAbierta = id;
    if (id) this.pasoActual = this.numeroPasoPorSeccion(id);
  }
  continuarSeccion(siguiente: SeccionRegistro['id']): void {
    this.seccionAbierta = this.resolverSeccionVisible(siguiente);
    this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta ?? 'comercio');
  }
  volver(): void { this.router.navigate(['/consulta_comercios']); }
  continuarDesdeDocumentos(): void {
    if (this.procesandoRevisionDocumental) return;
    if(this.flujoRevisionMD) { this.continuarRevisionMD(); return; }
    if (this.modoContextoBff) {
      if (!this.puedeFinalizarDocumentosBff) return;
      if (this.flujoRevisionBancaria) {
        const selected = this.progresoMD?.nodes.find(node => node.ref === this.nodoSeleccionado);
        if (selected?.requiresBankReview === false) this.seleccionarSiguienteNodoArbol();
        else this.guardarRevisionBff(true);
        return;
      }
      if (this.mostrarRegistrarClienteDocumentos) this.registrarClienteProspecto();
      else this.guardarRevisionDocumentos(true);
      return;
    }
    if (this.registrandoCliente || this.guardandoRevisionDocumentos) return;

    if (this.esEdicionPendiente) {
      if (!this.esMesaDigitalSesion) return;
      if (!this.documentosValidadosParaRegistro(this.documentosProspecto)) {
        this.mostrarModalRegistro('error', 'Documentos pendientes', 'Todos los documentos deben estar marcados como válidos para concluir la revisión.');
        return;
      }

      this.guardarRevisionDocumentos(false, () => {
        this.completarPaso('documentos');
        this.mostrarModalRegistro('success', 'Revisión concluida', 'La validación de documentos se guardó correctamente.');
      });
      return;
    }

    this.completarPaso('documentos');
    this.finalizar();
  }

  finalizar(): void {
    if (!this.esMesaDigitalSesion) return;
    if (this.nodeIDEdicion) {
      if (this.mostrarRegistrarClienteDocumentos) {
        this.registrarClienteProspecto();
        return;
      }
      if (this.esNodoExistente && this.documentosProspecto.length) {
        this.guardarRevisionDocumentos(false);
      }
      this.seleccionarSiguienteNodoArbol();
      return;
    }

    if (this.esNodoExistente && this.documentosProspecto.length) {
      this.guardarRevisionDocumentos(true);
      return;
    }

    this.guardarCapturaNodoActual();
    const nodoGuardado = this.nodoSeleccionado;
    this.guardarLiquidacionActual();
    this.consolidarNodoActual();
    if (this.seleccionarPrimerHijoNuevo(nodoGuardado)) return;
    this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta ?? 'comercio');
  }

  pasoCompletado(id: SeccionRegistro['id']): boolean {
    return this.pasosCompletados.has(this.clavePasoNodo(id))
      || (this.mostrarSoloPasosTresCincoRegistroTemporal && ['comercio', 'datos'].includes(id));
  }

  completarPaso(id: SeccionRegistro['id'], siguiente?: SeccionRegistro['id']): void {
    if (id === 'liquidacion' || id === 'accesos') return;
    if (this.soloConsulta) {
      if (siguiente) this.continuarSeccion(siguiente);
      return;
    }
    this.guardarCapturaNodoActual();
    this.guardarEstadoRegistroLocal();
    this.pasosCompletados.add(this.clavePasoNodo(id));
    if (siguiente) {
      this.seccionAbierta = this.resolverSeccionVisible(siguiente, id);
      this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta);
    }
  }

  guardarLiquidacion(): void {
    // La captura autorizada se procesa en RegistroProspectoCliente.
    return;
  }

  private seccionConInformacionRegistrada(id: SeccionRegistro['id']): boolean {
    if (this.modoContextoBff) {
      if (!this.cuentaNodoActual || this.cargandoCuentaComercio || this.errorCuentaComercio) return false;
      if (id === 'comercio') {
        const tipoComercio = this.comercioForm.getRawValue().tipoComercio;
        return !!this.contextoSeleccionado.nombreComercial && !!this.comercioForm.getRawValue().nivel
          && !!tipoComercio && tipoComercio !== 'No disponible';
      }
      if (id === 'datos') return true;
      if (id === 'liquidacion') return !!this.opcionLiquidacionConsulta;
      if (id === 'accesos') return this.accesosDisponiblesBff === true;
      return false;
    }
    if (!this.nodeIDEdicion || this.cargandoCuentaComercio || this.errorCuentaComercio) return false;
    if (id === 'liquidacion') return !!this.opcionLiquidacionConsulta;
    if (id === 'accesos') return this.accesosRegistrados;
    return false;
  }

  estadoPaso(id: SeccionRegistro['id']): string {
    if (id === 'documentos' && this.mostrarCatalogoCostosPendiente) {
  return 'Pendiente';
}
    if (this.modoContextoBff && id === 'documentos' && this.nodoSeleccionado === this.arbolServicio[0]?.id
      && this.todosNodosEnEstatus19(this.arbolServicio) && this.documentosCredencialesAprobadosBff
      && (!this.documentosProspecto.length || this.documentosNodoValidados(this.nodoSeleccionado))
      && !this.cargandoDocumentosProspecto && !this.errorDocumentosProspecto) return 'Completado';
    if (this.seccionConInformacionRegistrada(id)) return 'Completado';
    if (this.modoContextoBff && id === 'documentos' && !this.cargandoDocumentosProspecto
      && !this.errorDocumentosProspecto && this.documentosNodoValidados(this.nodoSeleccionado)) return 'Completado';
    if (this.esEdicionPendiente && id === 'documentos') {
      return this.documentosNodoValidados(this.nodoSeleccionado) ? 'Concluida' : 'Pendiente de revisión';
    }
    if (!this.modoContextoBff && this.mostrarSoloPasosTresCincoRegistroTemporal && ['comercio', 'datos'].includes(id)) return 'Completado';
    if (!this.modoContextoBff && this.esNodoExistente && id !== 'liquidacion' && id !== 'accesos' && id !== 'documentos') return 'Completado';
    if (!this.modoContextoBff && id === 'liquidacion' && this.tieneLiquidacion(this.nodoSeleccionado)) return 'Completado';
    if (!this.modoContextoBff && id === 'accesos' && this.pasoCompletado(id) && this.accesosTieneContenido(this.accesosForm.getRawValue())) return 'Completado';
    if (!this.modoContextoBff && id === 'documentos' && this.documentosNodoValidados(this.nodoSeleccionado)) return 'Terminado';
    if (this.seccionAbierta === id) return 'En curso';
    if (id === 'accesos') return 'Pendiente';
    if (!this.modoContextoBff && this.pasoCompletado(id)) return 'Completado';
    return 'Pendiente';
  }

  private datosGeneralesBffCompletos(): boolean {
    const datos = this.datosForm.getRawValue() as Record<string, unknown>;
    const opcionales = new Set(['numeroExterior', 'numeroInterior', 'entreCalle', 'yCalle']);
    const requeridos = this.camposDatosGenerales.filter(campo => !opcionales.has(campo));
    const direccionComercialRequerida = [
      'codigoPostalComercial', 'tipoVialidadComercial', 'nombreVialidadComercial',
      'coloniaComercial', 'localidadComercial', 'municipioComercial', 'entidadFederativaComercial'
    ];
    return [...requeridos, ...direccionComercialRequerida].every(campo =>
      typeof datos[campo] === 'string' && (datos[campo] as string).trim().length > 0);
  }

  pasoTerminado(id: SeccionRegistro['id']): boolean {
    if (this.seccionConInformacionRegistrada(id)) return true;
    if (this.pendienteRevisionEdicion && id === 'liquidacion') return this.registroFinal?.liquidacionCompleta ?? false;
    if (this.pendienteRevisionEdicion && id === 'accesos') return this.registroFinal?.accesosCompletos ?? false;
    const estado = this.estadoPaso(id);
    return estado === 'Completado' || estado === 'Terminado' || estado === 'Concluida';
  }

  rutaSeleccionada(): string {
    return this.buscarRuta(this.arbol, this.nodoSeleccionado).join(' > ');
  }

  rutaSeleccionadaConNivel(): string {
    return this.buscarRutaConNivel(this.arbol, this.nodoSeleccionado).join(' > ');
  }

  documentosNodoValidados(nodoId: string): boolean {
    if (nodoId === this.nodoSeleccionado && this.documentacionInicialExenta) return true;
    let documentos = nodoId === this.nodoSeleccionado
      ? this.documentosProspecto
      : this.documentosProspectoPorNodo[nodoId] ?? [];
    if (this.catalogoSoloConsultaPerfil10) documentos = documentos.filter(doc => !this.esCatalogoCostos(doc));
    if (this.modoContextoBff) {
      const confirmados = this.documentosConfirmadosBffPorNodo[nodoId];
      return !this.cargandoDocumentosProspecto && !this.errorDocumentosProspecto
        && !!confirmados && documentos.length > 0 && documentos.every(documento => {
          const ref = documento['ref'];
          return typeof ref === 'string' && confirmados[ref] === 'APPROVED' && documento.status === 'APPROVED';
        });
    }
    if (this.documentosValidadosParaRegistro(documentos)) return true;

    const nodo = this.buscarNodo(this.arbol, nodoId);
    if (this.nodeIDEdicion && nodo?.nivel === 'caja') {
      const rutaPadres = this.buscarRutaNodos(this.arbol, nodoId).filter(item => item.nivel !== 'caja');
      return rutaPadres.length > 0
        && rutaPadres.every(item => this.documentosValidadosParaRegistro(this.documentosProspectoPorNodo[item.id] ?? []));
    }

    return false;
  }

  private readonly registrosConfirmadosBff = new Set<string>();

  get esProspectoAdminBff(): boolean {
    return this.modoContextoBff && this.estatusDocumentalBff === '26 - PROSPECTO_ADMIN';
  }

  private get revisionListaParaRegistrarBff(): boolean {
    return this.esProspectoAdminBff && this.puedeVerRevisionDocumental && this.revisionPermitidaBff
      && this.esUltimoNodoSeleccionado && !this.registrosConfirmadosBff.has(this.contextoBff?.commerce.ref || '')
      && !this.cargandoDocumentosProspecto && !this.errorDocumentosProspecto
      && this.documentosValidadosParaRegistro(this.documentosProspecto);
  }

  get mostrarRegistrarClienteDocumentos(): boolean {
    if (this.mantenimientoActivoBff) return false;
    if (this.esPerfil12 || this.esPerfilConsulta11) return false;
    if (this.esProspectoAdminBff) return this.revisionListaParaRegistrarBff;
    if (this.modoContextoBff) return this.puedeVerRevisionDocumental && this.registroPermitidoBff && this.esUltimoNodoSeleccionado;
    return this.habilitarMesaDigitalEdicion && this.mostrarMesaDigitalProspecto && this.esUltimoNodoSeleccionado;
  }

  get esUltimoNodoSeleccionado(): boolean {
    if (this.flujoRevisionBancaria) return this.progresoMD?.selectedIsLast === true;
    const nodos = this.nodosPlanos(this.arbol).filter(nodo => nodo.nivel !== 'caja');
    return nodos.length > 0 && nodos[nodos.length - 1]?.id === this.nodoSeleccionado;
  }

  get textoFinalizarDocumentos(): string {
    if (this.registrandoCliente) return 'Registrando...';
    if (this.flujoRevisionBancaria) return this.guardandoRevisionDocumentos ? 'Guardando revisión...' : this.esUltimoNodoSeleccionado ? 'Guardar revisión' : 'Siguiente';
    if (this.esEdicionPendiente) return 'Concluir revisión';
    return this.mostrarRegistrarClienteDocumentos ? 'Registrar Cliente' : 'Siguiente';
  }

  get municipioComercialSeleccionado(): string {
    return this.datosForm.controls.municipioComercial.value?.trim() || '';
  }

  private mensajeErrorRegistroBff(error: { status?: number; error?: { code?: unknown } }): string {
    if (error?.status === 409 && error.error?.code === 'COMERCIOS_REGISTER_CONFLICT') {
      return 'El proveedor reportó un conflicto al registrar el cliente. No se confirmó el registro.';
    }
    return `No fue posible registrar el cliente. ${this.codigoBffSeguro(error?.error?.code)}`.trim();
  }

  private registrarClienteBff(revisionGuardada = false): void {
    if (this.esperarContextoBff(() => this.registrarClienteBff(revisionGuardada))) return;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado;
    if (!ref || this.registrosConfirmadosBff.has(ref) || !this.mostrarRegistrarClienteDocumentos || !this.puedeFinalizarDocumentosBff) return;
    if (this.esProspectoAdminBff && !revisionGuardada) {
      this.guardarRevisionBff(false, () => this.registrarClienteBff(true));
      return;
    }
    const generation = this.consultaCuentaActual;
    const vigente = () => this.contextoBff?.commerce.ref === ref && this.nodoSeleccionado === nodeRef && this.consultaCuentaActual === generation;
    this.registrandoCliente = true;
    this.mensajeObservacionesCliente = '';
    this.operacionDocumental(() => this.contextoService.registrarNodo(ref, nodeRef), () => this.registrandoCliente = false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (!vigente()) return;
        this.registrandoCliente = false;
        if (response?.success !== true) { this.mensajeObservacionesCliente = 'El registro no fue confirmado.'; this.mostrarModalRegistro('error', 'Registro no confirmado', this.mensajeObservacionesCliente); return; }
        this.registrosConfirmadosBff.add(ref);
        this.registroPermitidoBff = false;
        this.mostrarModalRegistro('success', 'Operación exitosa', 'Cliente registrado correctamente.');
        this.refrescarEstadoDocumentalBff();
      },
      error: error => {
        if (!vigente()) return;
        this.registrandoCliente = false;
        if (error.error?.code === 'COMERCIOS_REGISTER_PARTIALLY_COMPLETED') {
          this.registrosConfirmadosBff.add(ref);
          this.mensajeObservacionesCliente = 'La activación se confirmó, pero no se pudo completar la verificación final de sesión y referencias. No repitas el registro; vuelve a consultar el comercio.';
          this.mostrarModalRegistro('error', 'Operación parcialmente completada', this.mensajeObservacionesCliente);
          this.refrescarEstadoDocumentalBff();
          return;
        }
        const mensajeAprobado = 'El prospecto ya cuenta con un enlace activo, verifique o reporte al Administrador.';
        if (
  error.status === 409 &&
  error.error?.success === false &&
  (
    error.error?.code === '4002' ||
    error.error?.code === 'COMERCIOS_REGISTER_CONFLICT'
  )
) {
  this.mostrarModalRegistro('error', 'Error al registrar cliente', mensajeAprobado, 'Aceptar');
  return;
}
        this.mensajeObservacionesCliente = this.mensajeErrorRegistroBff(error);
        this.mostrarModalRegistro('error', 'No fue posible registrar', this.mensajeObservacionesCliente);
      }
    });
  }

  registrarClienteProspecto(): void {
    if (this.procesandoRevisionDocumental) return;
    if (this.modoContextoBff) { this.registrarClienteBff(); return; }
    if (!this.esMesaDigitalSesion) return;
    this.mensajeRegistroCliente = '';
    if (this.registrandoCliente) return;
    if (!this.mostrarMesaDigitalProspecto) {
      this.mostrarModalRegistro('error', 'Acción no disponible', 'Solo los prospectos pueden registrarse como cliente desde Mesa Digital.');
      return;
    }
    if (!this.esUltimoNodoSeleccionado) {
      this.mostrarModalRegistro('error', 'Acción no disponible', 'El cliente solo puede registrarse al llegar al último nodo que requiere revisión.');
      return;
    }
    const commerceGuid = this.commerceGuidPadreNodoSeleccionado();
    if (!commerceGuid) {
      this.mostrarModalRegistro('error', 'No fue posible registrar', 'No se encontró el commerceGuid del nodo padre.');
      return;
    }

    this.registrandoCliente = true;
    this.mensajeObservacionesCliente = '';
    this.operacionDocumental(() => this.validarDocumentosRutaRegistro()).subscribe({
      next: nivelPendiente => {
        if (nivelPendiente) {
          this.registrandoCliente = false;
          this.mostrarModalRegistro('error', 'Documentos pendientes', `Falta validar documentos en ${nivelPendiente}. Todos deben estar aprobados.`);
          return;
        }

        this.operacionDocumental(() => this.activarProspectoService.activarProspecto(commerceGuid), () => this.registrandoCliente = false).subscribe({
          next: respuesta => {
            if ((respuesta as { success?: boolean } | null)?.success === false) {
              this.mostrarModalRegistro('error', 'Operación no confirmada', 'El servicio no confirmó la operación.');
              return;
            }
            this.registrandoCliente = false;
            this.mostrarModalRegistro('success', 'Operación exitosa', 'Cliente registrado correctamente.');
            this.seleccionarSiguienteNodoArbol();
          },
          error: error => {
            this.registrandoCliente = false;
            this.mostrarModalRegistro('error', 'No fue posible registrar', this.obtenerMensajeErrorActivacion(error));
          }
        });
      },
      error: () => {
        this.registrandoCliente = false;
        this.mostrarModalRegistro('error', 'No fue posible registrar', 'No fue posible validar los documentos antes del registro.');
      }
    });
  }

  private operacionesDocumentales = 0;
  get procesandoRevisionDocumental(): boolean { return this.operacionesDocumentales > 0; }

  // Count nested requests so the same overlay covers writes and their final refresh.
  // defer also turns synchronous service exceptions into the normal error path.
  private operacionDocumental<T>(solicitud: () => Observable<T>, liberar = () => {}): Observable<T> {
    return defer(() => {
      if (!this.procesandoRevisionDocumental) this.modalRegistro.visible = false;
      this.operacionesDocumentales++;
      return this.operacionContextoBff(solicitud).pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => { liberar(); this.operacionesDocumentales--; })
      );
    });
  }

  private consultaDuranteOperacion<T>(solicitud: () => Observable<T>): Observable<T> {
    return this.procesandoRevisionDocumental ? this.operacionDocumental(solicitud) : this.operacionContextoBff(solicitud);
  }

  cerrarModalRegistro(): void {
    this.modalRegistro.visible = false;
  }

  private mostrarModalRegistro(tipo: 'success' | 'error', titulo: string, mensaje: string, boton = 'OK'): void {
    this.botonModalRegistro = boton;
    this.modalRegistro = { visible: true, tipo, titulo, mensaje };
  }

  private obtenerMensajeErrorActivacion(error: unknown): string {
    const respuesta = (error as { error?: unknown })?.error;
    const detalle = (respuesta as { error?: { message?: unknown } })?.error;
    const mensaje = detalle?.message;

    if (typeof mensaje === 'string' && mensaje.trim()) return mensaje.trim();
    if (typeof respuesta === 'string' && respuesta.trim()) return respuesta.trim();

    return 'No fue posible registrar el cliente.';
  }

  private validarDocumentosRutaRegistro(): Observable<string> {
    const niveles = this.nodosPlanos(this.arbol).filter(nodo => nodo.nivel !== 'caja');
    if (!niveles.length) return of('');

    return forkJoin(niveles.map(nodo => this.documentosNodoParaValidacion(nodo))).pipe(
      map(resultados => resultados.find(resultado => !resultado.validado)?.nivel || '')
    );
  }

  private documentosNodoParaValidacion(nodo: NodoRegistro): Observable<{ nivel: string; validado: boolean }> {
    if (this.modoContextoBff) return of({ nivel: '', validado: false });
    const documentosCache = this.documentosProspectoPorNodo[nodo.id];
    if (documentosCache) {
      return of({ nivel: this.etiquetaNodo(nodo), validado: this.documentosValidadosParaRegistro(documentosCache) });
    }

    const commerceID = nodo.commerceID || nodo.commerceGuid || '';
    if (!commerceID || commerceID === 'ND') return of({ nivel: this.etiquetaNodo(nodo), validado: false });

    return this.documentosProspectoService.consultarDocumentos(commerceID).pipe(
      map(respuesta => {
        const documentos = respuesta.success === false ? [] : this.documentosDesdeRespuesta(respuesta);
        this.documentosProspectoPorNodo[nodo.id] = documentos;
        return {
          nivel: this.etiquetaNodo(nodo),
          validado: this.documentosValidadosParaRegistro(documentos)
        };
      }),
      catchError(() => of({ nivel: this.etiquetaNodo(nodo), validado: false }))
    );
  }

  private precargarDocumentosRuta(nodoId: string): void {
    const ruta = this.buscarRutaNodos(this.arbol, nodoId).filter(nodo => nodo.nivel !== 'caja');
    const pendientes = ruta.filter(nodo => !this.documentosProspectoPorNodo[nodo.id]);
    if (!pendientes.length) return;

    forkJoin(pendientes.map(nodo => this.documentosNodoParaValidacion(nodo))).subscribe();
  }

  private documentosValidadosParaRegistro(documentos: DocumentoProspectoApi[]): boolean {
    if (this.catalogoSoloConsultaPerfil10) documentos = documentos.filter(doc => !this.esCatalogoCostos(doc));
    return documentos.length > 0 && documentos.every(documento => {
      const estado = this.estatusRevisionDocumento(documento);
      return estado === 'APPROVED';
    });
  }

  private commerceGuidPadreNodoSeleccionado(): string {
    const padre = this.buscarPadreNodo(this.arbol, this.nodoSeleccionado);
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    return this.commerceGuidRaizRegistro
      || padre?.commerceGuid
      || padre?.commerceID
      || nodo?.commerceGuid
      || nodo?.commerceID
      || this.commerceID
      || '';
  }

  private buscarPadreNodo(nodos: NodoRegistro[], id: string, padre?: NodoRegistro): NodoRegistro | undefined {
    for (const nodo of nodos) {
      if (nodo.id === id) return padre;
      const encontrado = this.buscarPadreNodo(nodo.hijos ?? [], id, nodo);
      if (encontrado) return encontrado;
    }
    return undefined;
  }

  private buscarRutaNodos(nodos: NodoRegistro[], id: string, ruta: NodoRegistro[] = []): NodoRegistro[] {
    for (const nodo of nodos) {
      const nuevaRuta = [...ruta, nodo];
      if (nodo.id === id) return nuevaRuta;
      const encontrada = this.buscarRutaNodos(nodo.hijos ?? [], id, nuevaRuta);
      if (encontrada.length) return encontrada;
    }
    return [];
  }

  private get siguienteNodoDocumentosPerfil12(): NodoRegistro | undefined {
  if (!this.esPerfil12 || !this.modoContextoBff) return undefined;

  const nodos = this.nodosPlanos(this.arbolServicio);

  const actual = nodos.findIndex(
    nodo => nodo.id === this.nodoSeleccionado
  );

  if (actual < 0) return undefined;

  return nodos.slice(actual + 1).find(
    nodo => nodo.nivel !== 'caja'
      && ![6, 7].includes(nodo.levelType ?? -1)
  );
}

get mostrarContinuarDocumentosPerfil12(): boolean {
  return !!this.siguienteNodoDocumentosPerfil12;
}

get puedeContinuarDocumentosPerfil12(): boolean {
  return this.mostrarContinuarDocumentosPerfil12
    && !this.procesandoRevisionDocumental
    && !this.guardandoRevisionDocumentos
    && !this.subiendoDocumento
    && !this.cargandoDocumentosProspecto
    && !this.cargandoCuentaComercio
    && !this.renovandoContextoBff
    && !this.contextoIrrecuperable
    && !this.registrandoCliente
    && !this.enviandoCredenciales
    && this.consultandoFechaCatalogo !== this.claveActa;
}

continuarDocumentosPerfil12(): void {
  if (!this.puedeContinuarDocumentosPerfil12) return;

  const siguiente = this.siguienteNodoDocumentosPerfil12;

  if (!siguiente) return;

  this.abrirRutaNodo(this.arbolServicio, siguiente.id);
  this.seleccionarNodo(siguiente);
  this.continuarSeccion('documentos');
}
  seleccionarSiguienteNodoArbol(conservarDocumentos = false): void {
    if (this.flujoRevisionBancaria) {
      const next = this.progresoMD?.nextRef;
      if (!next || !this.progresoMD?.nodes.some(node => node.ref === next && node.requiresBankReview)) return;
      const siguiente = this.buscarNodo(this.arbolServicio, next);
      if (!siguiente || siguiente.nivel === 'caja') return;
      this.abrirRutaNodo(this.arbolServicio, siguiente.id);
      this.seleccionarNodo(siguiente);
      this.seccionAbierta = this.resolverSeccionVisible('documentos');
      this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta);
      return;
    }
    const nodos = this.nodosPlanos(this.arbol);
    const indiceActual = nodos.findIndex(nodo => nodo.id === this.nodoSeleccionado);
    const siguiente = nodos.slice(indiceActual + 1).find(nodo => nodo.nivel !== 'caja' && (!conservarDocumentos || ![6,7].includes(nodo.levelType ?? -1)));
    if (!siguiente) return;

    this.abrirRutaNodo(this.arbol, siguiente.id);
    this.seleccionarNodo(siguiente);
    this.seccionAbierta = this.resolverSeccionVisible(conservarDocumentos ? 'documentos' : 'comercio');
    this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta);
  }

  private nodosPlanos(nodos: NodoRegistro[]): NodoRegistro[] {
    return nodos.flatMap(nodo => [nodo, ...this.nodosPlanos(nodo.hijos ?? [])]);
  }

  get documentosDisponiblesParaSubir(): DocumentoRequerido[] {
    const cargados = new Set(this.documentosProspecto.map(documento =>
      this.documentoCatalogoDesdeProspecto(documento, this.nombreDocumentoDesdeProspecto(documento))?.numero
    ));
    return this.documentos.filter(documento => (!this.catalogoSoloConsultaPerfil10 || documento.numero !== 17) && (!this.esPerfil12 || documento.numero === 17) && !cargados.has(documento.numero)
      && (!this.modoContextoBff || documento.numero <= 14 || !!documentoAdicional(documento.numero)));
  }

  get puedeSubirDocumentoBff(): boolean {
   if (this.mantenimientoSoloConsultaBff) return false;
   if (this.mantenimientoActivoBff) return this.cargaMantenimientoBff && this.documentosBffConsultados
     && this.puedeVerRevisionDocumental && !this.errorDocumentosProspecto
     && !this.cargandoDocumentosProspecto && !this.procesandoRevisionDocumental && !this.subiendoDocumento;
   
   if (this.esPerfil12) return this.perfil12En19 && this.permisosPerfil12?.upload === true
  && !this.cargandoCuentaComercio && !this.procesandoRevisionDocumental;
      return this.modoContextoBff && !this.documentacionInicialExenta && this.puedeVerRevisionDocumental && this.revisionPermitidaBff
      && this.nivelSeleccionado !== 'caja' && !!this.contextoBff?.commerce.ref && !!this.nodoSeleccionado
      && this.documentosBffConsultados && !this.errorDocumentosProspecto
      && !this.cargandoDocumentosProspecto && !this.cargandoCuentaComercio && !this.guardandoRevisionDocumentos;
  }

  subirDocumentoFaltante({ archivo, documento }: { archivo: File; documento: DocumentoRequerido }): void {
    if (this.esperarContextoBff(() => this.subirDocumentoFaltante({ archivo, documento }))) return;
    if (this.modoContextoBff ? !this.puedeSubirDocumentoBff : !this.esMesaDigitalSesion) return;
    if (this.procesandoRevisionDocumental || this.subiendoDocumento || this.cargandoDocumentosProspecto || this.cargandoCuentaComercio) return;
    this.mensajeCargaDocumento = '';
    const guid = this.commerceID?.trim();
    if (!this.modoContextoBff && (!guid || guid === 'ND')) {
      this.mensajeCargaDocumento = 'No se encontró el identificador del comercio para subir el documento.';
      return;
    }
    const cargaCatalogoPerfil12 = this.modoContextoBff && this.esPerfil12 && documento.numero === 17;
    if (!cargaCatalogoPerfil12 && !this.documentosDisponiblesParaSubir.some(item => item.numero === documento.numero)) return;
    const esImagen = [5, 6, 7].includes(documento.numero);
    const extension = archivo.name.split('.').pop()?.toLowerCase() ?? '';
    const tipos: Record<string, string> = esImagen
      ? { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }
      : { pdf: 'application/pdf' };
    const adicional = documentoAdicional(documento.numero);
    if (adicional ? !archivoAdicionalValido(archivo, documento.numero) : (!tipos[extension] || (archivo.type && archivo.type !== tipos[extension]) || archivo.size <= 0 || archivo.size > 10 * 1024 * 1024)) {
      this.mensajeCargaDocumento = `Selecciona un archivo ${documento.numero === 17 ? 'XLSX' : adicional?.extension.toUpperCase() ?? (esImagen ? 'PNG o JPG' : 'PDF')} válido, de máximo 10 MB.`;
      return;
    }
    if (this.modoContextoBff) {
      const ref = this.contextoBff!.commerce.ref;
      const nodeRef = this.nodoSeleccionado;
      const generation = this.consultaCuentaActual;
      const vigente = () => ref === this.contextoBff?.commerce.ref && nodeRef === this.nodoSeleccionado && generation === this.consultaCuentaActual;
      this.subiendoDocumento = true;
      this.operacionDocumental(() => this.contextoService.subirDocumentoNodo(ref, nodeRef, archivo, documento.numero),
        () => { if (vigente()) this.subiendoDocumento = false; }).pipe(
        takeUntilDestroyed(this.destroyRef)
      ).subscribe({
        next: respuesta => {
          if (!vigente()) return;
          if (respuesta?.success !== true || respuesta.uploaded !== 1) {
            this.mensajeCargaDocumento = 'La carga del documento no fue confirmada.';
            this.mostrarModalRegistro('error', 'No se pudo completar la operación', this.mensajeCargaDocumento);
            return;
          }
          this.mensajeCargaDocumento = this.esPerfil12
  ? ''
  : 'Documento subido correctamente.';
          this.mostrarModalRegistro('success', 'Documento cargado correctamente', 'El documento se subió correctamente y será revisado por el área correspondiente');
          this.consultarDocumentosProspecto();
        },
        error: error => {
          if (!vigente()) return;
          this.mensajeCargaDocumento = error.status === 403 ? 'No tienes autorización para subir documentos a este nodo.'
            : 'No fue posible subir el documento. Intenta nuevamente.';
          this.mostrarModalRegistro('error', 'No se pudo completar la operación', this.mensajeCargaDocumento);
        }
      });
      return;
    }
    const sufijos: Record<number, string> = {
      1: 'COMP_DOM', 2: 'ACTA_CONST', 3: 'INE', 4: 'CONTRATO',
      5: 'IMGE', 6: 'IMGI', 7: 'IMGI2', 8: 'ESCRI', 9: 'PODER',
      10: 'CONS', 11: 'EFIRMA', 12: 'INERL', 13: 'INETER',
      14: 'CARATULA_EDO_CTA', 15: 'CARTA_LIQUIDACION',
    };
    const sufijo = adicional?.sufijo ?? sufijos[documento.numero];
    if (!sufijo) return;
    const nodoId = this.nodoSeleccionado;
    const token = this.sesionPortal.getToken() || '';
    this.subiendoDocumento = true;
    this.operacionDocumental(() => this.preregistroDocumentosService.subirDocumentos([
      { guid, fileName: `${guid}_${sufijo}.${extension}`, file: archivo },
    ], token, { crearDirectorio: this.documentosProspecto.length === 0 }), () => this.subiendoDocumento = false).subscribe({
      next: respuestas => {
        if (nodoId !== this.nodoSeleccionado || guid !== this.commerceID) return;
        if (respuestas.some(respuesta => (respuesta as { success?: boolean } | null)?.success === false)) {
          this.mensajeCargaDocumento = 'No fue posible subir el documento. Intenta nuevamente.';
          this.mostrarModalRegistro('error', 'No se pudo completar la operación', this.mensajeCargaDocumento);
          return;
        }
        this.mensajeCargaDocumento = 'Documento subido correctamente.';
          this.mostrarModalRegistro('success', 'Documento cargado correctamente', 'El documento se subió correctamente y será revisado por el área correspondiente');
        this.consultarDocumentosProspecto();
      },
      error: () => {
        if (nodoId === this.nodoSeleccionado && guid === this.commerceID) {
          this.mensajeCargaDocumento = 'No fue posible subir el documento. Intenta nuevamente.';
          this.mostrarModalRegistro('error', 'No se pudo completar la operación', this.mensajeCargaDocumento);
        }
      },
    });
  }

  seleccionarArchivo(event: Event, documento: DocumentoRequerido): void {
    if (!this.esMesaDigitalSesion) return;
    const input = event.target as HTMLInputElement;
    const archivo = input.files?.[0];
    if (!archivo) return;
    documento.archivo = archivo;
    documento.archivoNombre = archivo.name;
  }

  actualizarEstatusDocumento(documento: DocumentoRequerido, estado: EstatusDocumentoProspecto): void {
    if (this.modoContextoBff) {
      if (!this.puedeRevisarDocumentosBff) return;
      const row = this.documentosProspecto.find(item => item['ref'] === documento.archivoId);
      if (this.catalogoSoloConsultaPerfil10 && row && this.esCatalogoCostos(row)) return;
      if (!row || !['APPROVED', 'REJECTED'].includes(estado)) return;
      this.revisionesMDGuardadas.delete(this.claveActa);
      row.status = estado;
      documento.estatusRevision = estado;
      documento.estado = this.traducirEstatusDocumento(estado);
      return;
    }
    if (!this.esMesaDigitalSesion || !this.habilitarMesaDigitalEdicion) return;
    documento.estatusRevision = estado;
    documento.estado = this.traducirEstatusDocumento(estado);

    const documentoProspecto = this.documentosProspecto.find(item => this.idDocumentoCargado(item) === documento.archivoId);
    if (documentoProspecto) {
      documentoProspecto.status = estado;
    }
    this.documentosProspectoPorNodo[this.nodoSeleccionado] = this.documentosProspecto;
  }

  verDocumentoProspecto(documento: DocumentoRequerido): void {
    if (this.modoContextoBff) {
      const ref = this.contextoBff?.commerce.ref;
      const nodeRef = this.nodoSeleccionado;
      const selected = this.documentosProspecto.find(row => row['ref'] === documento.archivoId);
      if (!ref || !selected || typeof selected['ref'] !== 'string') return;
      const url = this.contextoService.archivoNodoUrl(ref, nodeRef, selected['ref']);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (documento.s3Key) {
      const ventanaDocumento = window.open('about:blank', '_blank');
      if (ventanaDocumento) ventanaDocumento.opener = null;

      this.documentosProspectoService.consultarUrlArchivo(documento.s3Key).subscribe({
        next: url => {
          if (url) {
            if (ventanaDocumento) {
              ventanaDocumento.location.href = url;
            } else {
              window.open(url, '_blank', 'noopener,noreferrer');
            }
            return;
          }

          ventanaDocumento?.close();
          this.errorDocumentosProspecto = 'El servicio no regreso una URL para abrir este documento.';
        },
        error: () => {
          ventanaDocumento?.close();
          this.errorDocumentosProspecto = 'No fue posible consultar la URL del documento.';
        }
      });
      return;
    }

    if (documento.archivoUrl) {
      window.open(documento.archivoUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    this.errorDocumentosProspecto = 'El servicio no regreso una URL para abrir este documento.';
  }

  private codigoBffSeguro(code: unknown): string {
    return typeof code === 'string' && /^COMERCIOS_[A-Z_]{1,80}$/.test(code) ? code : '';
  }

  private padreExentoDocumentacionBff = false;
  get documentacionInicialExenta(): boolean {
    return this.modoContextoBff && this.actaNodo === this.claveActa
      && [25,26,30,35].includes(this.actaStatus ?? -1) && this.padreExentoDocumentacionBff;
  }
  continuarPadreAgrupador(): void {
    if (!this.documentacionInicialExenta || this.procesandoRevisionDocumental || !this.puedeVerRevisionDocumental) return;
    if (this.flujoRevisionMD) this.continuarRevisionMD();
    else this.seleccionarSiguienteNodoArbol();
  }

  progresoMD: ProgresoRevisionMD | null = null;
  get flujoRevisionBancaria(): boolean { return this.modoContextoBff && this.actaNodo === this.claveActa && this.actaStatus === 33; }
  private revisionesMDGuardadas = new Set<string>();
  get flujoRevisionMD(): boolean { return this.modoContextoBff && this.actaNodo===this.claveActa && this.actaStatus===35; }

 get accionRevisionMD(): 'Continuar' | 'Registrar' | null {
  if (
    !this.flujoRevisionMD ||
    !this.progresoMD ||
    this.cargandoDocumentosProspecto ||
    this.errorDocumentosProspecto ||
    !this.puedeVerRevisionDocumental ||
    !this.revisionPermitidaBff
  ) return null;

  if (!this.documentosNodoValidados(this.nodoSeleccionado)) {
    return null;
  }

  if (this.progresoMD.canRegister) {
    return 'Registrar';
  }

  return this.progresoMD.nextRef ? 'Continuar' : null;
}


  get pendientesRevisionMD(): string {
    if(!this.flujoRevisionMD) return '';
    if(!this.progresoMD) return 'No fue posible verificar la documentación completa del árbol. Vuelve a consultar.';
    return this.progresoMD.nodes.filter(n=>n.pending.length).map(n=>`${n.name || 'Nodo'}: documentos ${n.pending.join(', ')}`).join('; ');
  }
  continuarRevisionMD(): void {
    if (this.esperarContextoBff(() => this.continuarRevisionMD())) return;
    if (this.procesandoRevisionDocumental) return;
    if(!this.accionRevisionMD || this.guardandoRevisionDocumentos || this.registrandoCliente) return;
    if(this.accionRevisionMD==='Continuar') {
      const next=this.buscarNodo(this.arbolServicio,this.progresoMD!.nextRef!);
      if(next && next.nivel!=='caja') this.seleccionarNodo(next);
      return;
    }
    const ref=this.contextoBff!.commerce.ref,node=this.nodoSeleccionado,key=this.claveActa;
    this.registrandoCliente=true;
    this.operacionDocumental(() => this.contextoService.registrarRevisionMD(ref,node), () => this.registrandoCliente = false).pipe(takeUntilDestroyed(this.destroyRef),finalize(()=>this.registrandoCliente=false)).subscribe({
      next: result=>{
        if(this.claveActa!==key) return;
        if(result.success!==true || result.idStatus!==31) { this.mostrarModalRegistro('error','Cambio no confirmado','No se pudo confirmar el estatus 31.');return; }
        this.actaStatus=31;this.progresoMD=null;
        this.mostrarModalRegistro('success','Estatus actualizado','El comercio pasó a PENDIENTE CUENTAS LIQUIDACIÓN.');
        this.refrescarEstadoDocumentalBff();
      }, error:()=>{
        if(this.claveActa!==key) return;
        this.mostrarModalRegistro('error','Cambio no confirmado','No se pudo completar el registro. Verifica la documentación y el estatus actual.');
        this.refrescarEstadoDocumentalBff();
      }
    });
  }

  // Evidencia del GET autorizado, independiente de cambios locales del formulario.
  private liquidacionConfirmadaCatalogo: { nodo: string; tipo: unknown } | null = null;
  private fechasCatalogoPorNodo: Record<string, Record<string, string>> = {};

get catalogosConFecha(): string[] {
  if (
    !this.modoContextoBff ||
    !this.documentosBffConsultados ||
    this.cargandoDocumentosProspecto
  ) return [];

  return this.documentosProspecto
    .filter(documento => this.esCatalogoCostos(documento))
    .map(documento => String(documento['ref'] || ''))
    .filter(Boolean);
}

get puedeEditarFechaCatalogo(): boolean {
  if (this.mantenimientoSoloConsultaBff) return false;
  if (this.esPerfilConsulta11 || this.catalogoSoloConsultaPerfil10) return false;

  return this.modoContextoBff
    && this.actaNodo === this.claveActa
    && this.actaStatus === 19
    && this.liquidacionConfirmadaCatalogo?.nodo === this.claveActa
    && ['NETWORK', 'OTHER_BANK', 'OTHER_BANK_AND_NETWORK'].includes(
      String(this.liquidacionConfirmadaCatalogo.tipo)
    )
    && !this.documentacionSoloConsulta
    && (this.esPerfil12
      ? this.perfil12En19 && this.permisosPerfil12?.date === true
      : this.puedeRevisarDocumentosBff)
    && !this.procesandoRevisionDocumental
    && this.consultandoFechaCatalogo !== this.claveActa;
}

  get fechasCatalogo(): Record<string, string> {
    return this.fechasCatalogoPorNodo[this.claveActa] ?? {};
  }


  get mostrarCatalogoCostosPendiente(): boolean {
  const perfil = Number(this.sesionPortal.getSessionValue('idPerfil'));

  return perfil === 12
    && this.modoContextoBff
    && this.actaNodo === this.claveActa
    && this.actaStatus === 19
    && this.documentosBffConsultados
    && !this.cargandoDocumentosProspecto
    && !this.errorDocumentosProspecto
    && (
      !this.catalogosConFecha.length
      || this.catalogosConFecha.some(
        ref => !this.fechasCatalogo[ref]
      )
    );
}
  private consultandoFechaCatalogo = '';
  private consultarFechaCatalogo(): void {
    const key = this.claveActa;
    if (!this.catalogosConFecha.length || this.consultandoFechaCatalogo === key) return;
    this.consultandoFechaCatalogo = key;
    delete this.fechasCatalogoPorNodo[key];
    const refs = [...this.catalogosConFecha];
    this.consultaDuranteOperacion(() => this.contextoService.consultarFechaCatalogo(this.contextoBff!.commerce.ref, this.nodoSeleccionado))
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => { if (this.consultandoFechaCatalogo === key) this.consultandoFechaCatalogo = ''; }))
      .subscribe({ next: result => {
        if (this.claveActa !== key) return;
        const fecha = result.costCatalogUploadDate;
        if (result.success !== true || (fecha != null && !this.fechaCatalogoConfirmadaValida(fecha))) {
          this.mostrarModalRegistro('error', 'Fecha no confirmada', 'No fue posible recuperar la fecha de aprobación del Catálogo de Costos.'); return;
        }
        this.fechasCatalogoPorNodo[key] = Object.fromEntries(refs.map(ref => [ref, fecha ? this.fechaCatalogoVisible(fecha) : '']));
      }, error: () => {
        if (this.claveActa === key) this.mostrarModalRegistro('error', 'Fecha no confirmada', 'No fue posible recuperar la fecha de aprobación del Catálogo de Costos.');
      } });
  }
  private fechaCatalogoConfirmadaValida(fecha: string): boolean {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(fecha)) return false;
    const date = new Date(fecha + 'Z');
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19) === fecha;
  }
  private fechaCatalogoVisible(fecha: string): string {
    const [year, month, day] = fecha.slice(0, 10).split('-');
    return `${day}/${month}/${year}`;
  }
  capturarFechaCatalogo({ ref, fecha }: { ref: string; fecha: string }): void {
    if (this.esperarContextoBff(() => this.capturarFechaCatalogo({ ref, fecha }))) return;

   if (
  !this.puedeEditarFechaCatalogo ||
  !this.catalogosConFecha.includes(ref)
) return;
    const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(fecha);
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map(value => String(value).padStart(2, '0')).join(':');
    const timestamp = match ? `${match[3]}-${match[2]}-${match[1]}T${time}` : '';

    const hoy = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Mexico_City',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());

if (
  !this.fechaCatalogoConfirmadaValida(timestamp) ||
  timestamp.slice(0, 10) > hoy
) {
  this.mostrarModalRegistro(
    'error',
    'Fecha inválida',
    'Selecciona una fecha válida que no sea posterior al día de hoy.'
  );
  return;
}
    const key = this.claveActa;
    this.operacionDocumental(() => this.contextoService.guardarFechaCatalogo(this.contextoBff!.commerce.ref, this.nodoSeleccionado, timestamp), () => {})
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: result => {
        if (this.claveActa !== key) return;
        if (result.success !== true || result.costCatalogUploadDate !== timestamp) {
          this.mostrarModalRegistro('error', 'Fecha no confirmada', 'No se confirmó la persistencia de la fecha de aprobación.'); return;
        }
        this.fechasCatalogoPorNodo[key] = { ...this.fechasCatalogo, [ref]: fecha };
        this.mostrarModalRegistro('success', 'Fecha guardada correctamente', 'La fecha de aprobación del Catálogo de Costos quedó confirmada.');
      }, error: () => {
        if (this.claveActa === key) this.mostrarModalRegistro('error', 'Fecha no guardada', 'No se confirmó la fecha de aprobación del Catálogo de Costos. Consulta nuevamente antes de reintentar.');
      } });
  }

  private actaStatus: number | null = null;
  private actaNodo = '';
  private actaPermitida = false;
  private textosActa: Record<string,string> = {};
  cargandoActa = false;
private actaConsultada = '';
private solicitudActa = 0;
  guardandoActa = false;
get actaBloqueada(): boolean {
  return this.guardandoActa ||
    this.cargandoActa ||
    this.actaConsultada !== this.claveActa;
}
  private get claveActa(): string { return `${this.contextoBff?.commerce.ref ?? ''}:${this.nodoSeleccionado}`; }
  get textoActa(): string { return this.textosActa[this.claveActa] ?? ''; }
  set textoActa(value: string) { this.textosActa[this.claveActa] = value; }
 get mostrarActaConstitutiva(): boolean {
  return this.modoContextoBff &&
    this.actaNodo === this.claveActa &&
    (
      this.actaPermitida ||
      (
        (this.esPerfil12 || this.mantenimientoSoloConsultaBff) &&
        this.nivelSeleccionado !== 'caja'
      )
    );
}


guardarInformacionActa(): void {
    if (this.mantenimientoSoloConsultaBff) return;
    if (this.esPerfil12) return;
    if (this.esperarContextoBff(() => this.guardarInformacionActa())) return;
  if (this.procesandoRevisionDocumental) return;
  if (
    !this.mostrarActaConstitutiva ||
    this.guardandoActa ||
    this.cargandoActa ||
    this.actaConsultada !== this.claveActa
  ) return;

  const ref = this.contextoBff!.commerce.ref;
  const node = this.nodoSeleccionado;
  const key = this.claveActa;
  const texto = this.textoActa.trim();

  if (!texto || texto.length > 4096) {
    this.mostrarModalRegistro(
      'error',
      'Información requerida',
      'Captura la información del acta constitutiva. Máximo 4096 caracteres.'
    );
    return;
  }

  this.guardandoActa = true;

  this.operacionDocumental(() => this.contextoService.avanzarRevisionActa(ref, node, texto), () => this.guardandoActa = false)
    .pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.guardandoActa = false)
    )
    .subscribe({
      next: result => {
        if (this.claveActa !== key) return;

        if (
          result?.success !== true ||
          result.informationSaved !== true
        ) {
          this.mostrarModalRegistro(
            'error',
            'Información no confirmada',
            'No se pudo confirmar el almacenamiento de la información.'
          );
          return;
        }

        this.textosActa[key] = texto;

        if (result.statusChanged === true && result.idStatus === 35) {
          this.actaStatus = 35;

          this.mostrarModalRegistro(
            'success',
            'Información guardada',
            'La información se guardó correctamente. El comercio pasó al estatus 35 – EN VALIDACIÓN DOCUMENTACIÓN MD.'
          );

          this.refrescarEstadoDocumentalBff();
        } else {
          this.mostrarModalRegistro(
            'success',
            'Información guardada',
            'La información del acta constitutiva se guardó correctamente.'
          );
        }
      },
      error: error => {
        if (this.claveActa !== key) return;

        if (error?.error?.code === 'COMERCIOS_ACTA_PARTIALLY_COMPLETED') {
          this.mostrarModalRegistro(
            'error',
            'Información guardada',
            'El texto fue almacenado, pero no se pudo confirmar el estado final del comercio.'
          );

          this.refrescarEstadoDocumentalBff();
          return;
        }

        this.mostrarModalRegistro(
          'error',
          'No fue posible confirmar el guardado',
          'Consulta la información almacenada antes de volver a intentarlo.'
        );

        this.actaConsultada = '';
        this.consultarInformacionActa();
      }
    });
}

private consultarInformacionActa(): void {
  if (!this.mostrarActaConstitutiva || (this.esPerfilConsulta11 && this.cargandoActa)) return;

  const ref = this.contextoBff!.commerce.ref;
  const node = this.nodoSeleccionado;
  const key = this.claveActa;
  const solicitud = ++this.solicitudActa;

  this.cargandoActa = true;
  this.actaConsultada = '';
  if (this.esPerfil12) delete this.textosActa[key];
  if (this.esPerfilConsulta11) this.errorConsultaActa11 = null;

  this.consultaDuranteOperacion(() => this.contextoService.consultarInformacionActa(ref, node))
    .pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        if (this.solicitudActa === solicitud) {
          this.cargandoActa = false;
        }
      })
    )
    .subscribe({
      next: respuesta => {
        if (
          this.claveActa !== key ||
          this.solicitudActa !== solicitud
        ) return;

        if (
          respuesta?.success !== true ||
          typeof respuesta.articlesOfIncorporation !== 'string'
        ) {
          if (this.esPerfilConsulta11) {
            this.errorConsultaActa11 = {key, message:'No fue posible confirmar la información del acta constitutiva. Reintenta la consulta antes de guardar.'};
            return;
          }
          if (this.procesandoRevisionDocumental && this.modalRegistro.visible && this.modalRegistro.tipo === 'error') return;
          this.mostrarModalRegistro(
            'error',
            'Información no disponible',
            'No fue posible consultar el acta constitutiva.'
          );
          return;
        }

        this.textosActa[key] = respuesta.articlesOfIncorporation;
        this.actaConsultada = key;
      },
      error: () => {
        if (
          this.claveActa !== key ||
          this.solicitudActa !== solicitud
        ) return;

        if (this.esPerfilConsulta11) {
          this.errorConsultaActa11 = {key, message:'No fue posible consultar la información del acta constitutiva. Reintenta la consulta antes de guardar.'};
          return;
        }
        if (this.procesandoRevisionDocumental && this.modalRegistro.visible && this.modalRegistro.tipo === 'error') return;
        this.mostrarModalRegistro(
          'error',
          'Información no disponible',
          'No fue posible consultar la información del acta constitutiva.'
        );
      }
    });
}

private errorConsultaActa11: {key:string;message:string} | null = null;
get mensajeConsultaActa11(): string {
  return this.esPerfilConsulta11 && this.errorConsultaActa11?.key === this.claveActa ? this.errorConsultaActa11.message : '';
}
reintentarConsultaActa11(): void {
  if (this.esPerfilConsulta11 && !this.cargandoActa && !this.guardandoActa) this.consultarInformacionActa();
}

  get estatusDocumentalBff(): string {
    const status = this.contextoBff?.commerce.status?.trim() || '';
    const normalized = status.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toUpperCase().replace(/^\d+\s*[-–]\s*/, '').replace(/\s+/g, '_');
    if (['26', 'PROSPECTO_ADMIN'].includes(normalized)) return '26 - PROSPECTO_ADMIN';
    if (['30', 'EN_REVISION_DOCUMENTACION'].includes(normalized)) return '30 - EN REVISIÓN DOCUMENTACIÓN';
    if (['31', 'PENDIENTE_CUENTAS_LIQUIDACION'].includes(normalized)) return '31 - PENDIENTE CUENTAS LIQUIDACIÓN';
    return status;
  }

  private refrescarEstadoDocumentalBff(avanzar = false): void {
    const ref = this.contextoBff?.commerce.ref;
    if (!ref) return;
    const nodeRef = this.nodoSeleccionado;
    const generation = this.consultaCuentaActual;
    const vigente = () => this.contextoBff?.commerce.ref === ref && this.nodoSeleccionado === nodeRef
      && this.consultaCuentaActual === generation;
    this.revisionPermitidaBff = false;
    this.registroPermitidoBff = false;
    this.documentosConfirmadosBffPorNodo = {};
    this.consultaDuranteOperacion(() => this.contextoService.consultarContexto(ref)).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: value => {
        if (!vigente()) return;
        if (!value.success || value.commerce?.ref !== ref) {
          this.mensajeObservacionesCliente = 'No se pudo verificar el contexto actualizado. Vuelve a consultar el comercio.';
          if (this.procesandoRevisionDocumental && this.modalRegistro.tipo !== 'error') this.mostrarModalRegistro('error', 'Verificación pendiente', 'La operación respondió, pero no se pudo verificar el contexto actualizado. Vuelve a consultar el comercio antes de repetirla.');
          return;
        }
        this.contextoBff = value;
        if (avanzar && this.flujoRevisionBancaria) {
          if (this.progresoMD?.selectedApproved && this.progresoMD.nextRef) this.seleccionarSiguienteNodoArbol();
          else this.consultarDocumentosProspecto();
        }
        else if (avanzar && !this.esUltimoNodoSeleccionado) this.seleccionarSiguienteNodoArbol(true);
        else this.consultarDocumentosProspecto();
      },
      error: () => {
        if (!vigente()) return;
        this.mensajeObservacionesCliente = 'No se pudo verificar el contexto actualizado. Vuelve a consultar el comercio.';
          if (this.procesandoRevisionDocumental && this.modalRegistro.tipo !== 'error') this.mostrarModalRegistro('error', 'Verificación pendiente', 'La operación respondió, pero no se pudo verificar el contexto actualizado. Vuelve a consultar el comercio antes de repetirla.');
      }
    });
  }

  private guardarRevisionBff(avanzar: boolean, alGuardar?: () => void): void {
    if (this.esPerfil12) { if (!avanzar) this.guardarComentariosPerfil12(); return; }
    if (this.esperarContextoBff(() => this.guardarRevisionBff(avanzar, alGuardar))) return;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado;
    if (!ref || this.registrandoCliente || !this.puedeRevisarDocumentosBff) return;
    const documents = this.documentosProspecto.filter(doc => !this.catalogoSoloConsultaPerfil10 || !this.esCatalogoCostos(doc))
      .map(doc => ({ ref: String(doc['ref'] ?? ''), status: this.estatusDocumentoParaEnvio(doc) }));
    if ((!documents.length && !this.esPerfilConsulta11 && !this.mantenimientoActivoBff) || documents.length > 100 || documents.some(doc => !doc.ref || !['APPROVED', 'REJECTED', 'IN_REVIEW'].includes(doc.status))) return;
    const notes = this.observacionesInternasMesaDigital.trim();
    if (notes.length > 4096) { this.mensajeObservacionesCliente = 'Las observaciones no deben superar 4096 caracteres.'; return; }
    const generation = this.consultaCuentaActual;
    const vigente = () => this.contextoBff?.commerce.ref === ref && this.nodoSeleccionado === nodeRef && this.consultaCuentaActual === generation;
    this.guardandoRevisionDocumentos = true;
    this.mensajeObservacionesCliente = '';
    // Avanzar es navegación; finalizar requiere que el BFF haya identificado este nodo como el último bancario.
    const finalizarRevision = this.flujoRevisionBancaria && avanzar && this.progresoMD?.selectedIsLast === true;
    this.operacionDocumental(() => this.contextoService.guardarRevisionNodo(ref, nodeRef, documents, notes || null, finalizarRevision), () => this.guardandoRevisionDocumentos = false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (!vigente()) return;
        this.guardandoRevisionDocumentos = false;
        if (response?.success !== true) { this.mensajeObservacionesCliente = 'El guardado no fue confirmado.'; this.mostrarModalRegistro('error', 'Guardado no confirmado', this.mensajeObservacionesCliente); return; }
        if (this.mantenimientoActivoBff) {
          if (response.activeMaintenance !== true || response.statusChanged !== false) {
            this.mostrarModalRegistro('error', 'Verificación pendiente', 'No fue posible confirmar la conservación del estatus comercial.');
            return;
          }
          this.consultarRelacionNodoBff('documentos', false, true);
          return;
        }
        if(this.flujoRevisionMD) {
          if(!response.reviewProgress) { this.mensajeObservacionesCliente='La revisión no tiene una verificación documental completa.';this.mostrarModalRegistro('error','Verificación pendiente',this.mensajeObservacionesCliente);return; }
          this.progresoMD=response.reviewProgress;
          this.revisionesMDGuardadas.add(this.claveActa);
          this.mostrarModalRegistro('success','Revisión confirmada','La revisión documental fue confirmada correctamente.');
          // This response already verifies persisted documents and the whole tree.
          // A second read can discard that confirmed progress before Registrar is shown.
          this.documentosConfirmadosBffPorNodo[nodeRef] = Object.fromEntries(documents.map(doc => [doc.ref, doc.status]));
          return;
        }
        if (response.statusChanged === true && response.idStatus === 36) {
  this.actaStatus = 36;

  this.mostrarModalRegistro(
    'success',
    'Estatus actualizado',
    'El comercio pasó a PENDIENTE ACCESOS A PLATAFORMA.'
  );

  this.refrescarEstadoDocumentalBff();
  return;
}
        if (this.flujoRevisionBancaria) {
          if (response.reviewProgress?.rootStatus !== 33) {
            this.progresoMD = null;
            this.mostrarModalRegistro('error', 'Verificación pendiente', 'La revisión respondió, pero no se pudo verificar el progreso bancario. Vuelve a consultar antes de continuar.');
            this.refrescarEstadoDocumentalBff();
            return;
          }
          this.progresoMD = response.reviewProgress;
          this.mensajeObservacionesCliente = response.message || 'Revisión guardada correctamente.';
          this.mostrarModalRegistro('success', 'Revisión guardada', this.mensajeObservacionesCliente);
          this.refrescarEstadoDocumentalBff(avanzar);
          return;
        }
        if (alGuardar) { alGuardar(); return; }
        this.mostrarModalRegistro('success', 'Operación exitosa', response.message || 'Revisión guardada correctamente.');
        this.refrescarEstadoDocumentalBff(avanzar);
      },
      error: error => {
        if (!vigente()) return;
        this.guardandoRevisionDocumentos = false;
        if (error.error?.code === 'COMERCIOS_REVIEW_PARTIALLY_COMPLETED') {
          this.mensajeObservacionesCliente = 'La revisión se guardó, pero no se pudo completar la verificación final de sesión y referencias. Vuelve a consultar el comercio antes de continuar.';
          this.mostrarModalRegistro('error', 'Operación parcialmente completada', this.mensajeObservacionesCliente);
          this.refrescarEstadoDocumentalBff();
          return;
        }
        if ([401, 403, 409, 422].includes(error.status)) this.revisionPermitidaBff = false;
        this.codigoRevisionBff = this.codigoBffSeguro(error.error?.code);
        this.mensajeObservacionesCliente = `No fue posible guardar la revisión. ${this.codigoRevisionBff}`.trim();
        this.mostrarModalRegistro('error', 'No fue posible guardar', this.mensajeObservacionesCliente);
      }
    });
  }

  private enviarObservacionesBff(): void {
    if (this.esperarContextoBff(() => this.enviarObservacionesBff())) return;
    const ref = this.contextoBff?.commerce.ref;
    const nodeRef = this.nodoSeleccionado;
    if (!ref || !this.puedeNotificarBff) return;
    const email = this.emailNotificacionMesaDigital.trim();
    if (!email || email.length > 254 || /[\u0000-\u001f\u007f]/.test(email) ||
        !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email) || email.split('@')[0].length > 64) {
      this.mostrarModalRegistro('error', 'Correo inválido', 'Captura un solo correo válido de hasta 254 caracteres.'); return;
    }
    const observations = this.observacionesClienteMesaDigital.trim();
    if (!observations || observations.length > 4096) {
      this.mostrarModalRegistro('error', 'Datos incompletos', 'Captura observaciones de hasta 4096 caracteres.'); return;
    }
    const generation = this.consultaCuentaActual;
    const vigente = () => this.contextoBff?.commerce.ref === ref && this.nodoSeleccionado === nodeRef && this.consultaCuentaActual === generation;
    // Messages arrive sanitized by the BFF. Never render technical codes or HTML.
    const mensajePublico = (body: { message?: unknown; error?: { message?: unknown } } | null | undefined): string | undefined => {
      return [body?.error?.message, body?.message].find((value): value is string =>
        typeof value === 'string' && !!value.trim() && value.length <= 2000 &&
        !/[<>\u0000-\u001f\u007f]|\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/.test(value));
    };
    const mostrarErrorEnvio = (mensaje?: string) => {
      this.mensajeObservacionesCliente = '';
      this.mostrarModalRegistro('error', 'No fue posible enviar la notificación',
        mensaje ?? 'Estamos teniendo complicaciones para atender tu solicitud. Por favor, inténtalo más tarde.', 'Entendido');
    };
    this.enviandoNotificacionMesaDigital = true;
    this.mensajeObservacionesCliente = '';
    this.operacionDocumental(() => this.contextoService.enviarObservacionesNodo(ref, nodeRef, observations, email), () => this.enviandoNotificacionMesaDigital = false).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (!vigente()) return;
        this.enviandoNotificacionMesaDigital = false;
        const mensaje = mensajePublico(response);
        if (response?.success !== true || response.error) {
          mostrarErrorEnvio(mensaje);
          return;
        }
        this.observacionesClienteMesaDigital = '';
        this.mostrarModalRegistro('success', 'Operación exitosa', mensaje ?? 'Notificación enviada correctamente.');
      },
      error: error => {
        if (!vigente()) return;
        this.enviandoNotificacionMesaDigital = false;
        if ([401, 403, 409, 422].includes(error.status)) this.notificacionPermitidaBff = false;
        this.codigoNotificacionBff = this.codigoBffSeguro(error.error?.code);
        mostrarErrorEnvio(mensajePublico(error.error));
      }
    });
  }

  enviarNotificacionMesaDigital(): void {
    if (this.procesandoRevisionDocumental) return;
    if (this.modoContextoBff) { this.enviarObservacionesBff(); return; }
    if (!this.esMesaDigitalSesion) return;
    const email = this.emailNotificacionMesaDigital.trim();
    const observations = this.observacionesClienteMesaDigital.trim();

    this.mensajeObservacionesCliente = '';

    if (!email) {
      this.mostrarModalRegistro('error', 'Datos incompletos', 'Captura el email del cliente.');
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      this.mostrarModalRegistro('error', 'Email inválido', 'Captura un email válido.');
      return;
    }

    if (!observations) {
      this.mostrarModalRegistro('error', 'Datos incompletos', 'Captura las observaciones para el cliente.');
      return;
    }

    this.enviandoNotificacionMesaDigital = true;
    this.operacionDocumental(() => this.documentosProspectoService.enviarObservaciones({ email, observations }), () => this.enviandoNotificacionMesaDigital = false).subscribe({
      next: respuesta => {
        if ((respuesta as { success?: boolean } | null)?.success === false) {
          this.mostrarModalRegistro('error', 'Operación no confirmada', 'El servicio no confirmó la operación.');
          return;
        }
        this.enviandoNotificacionMesaDigital = false;
        this.observacionesClienteMesaDigital = '';
        this.emailNotificacionMesaDigital = '';
        this.mostrarModalRegistro('success', 'Operación exitosa', 'Notificación enviada correctamente.');
      },
      error: () => {
        this.enviandoNotificacionMesaDigital = false;
        this.mostrarModalRegistro('error', 'No fue posible enviar', 'No fue posible enviar la notificación.');
      }
    });
  }

  private guardarComentariosPerfil12(): void {
    if (this.esperarContextoBff(() => this.guardarComentariosPerfil12())) return;
    if (!this.puedeComentarPerfil12 || this.procesandoRevisionDocumental) return;
    const notes = this.observacionesInternasMesaDigital.trim();
    if (notes.length > 4096) return;
    const ref = this.contextoBff!.commerce.ref, node = this.nodoSeleccionado, generation = this.consultaCuentaActual;
    const vigente = () => ref === this.contextoBff?.commerce.ref && node === this.nodoSeleccionado && generation === this.consultaCuentaActual;
    this.guardandoRevisionDocumentos = true;
    this.operacionDocumental(() => this.contextoService.guardarRevisionNodo(ref, node, [], notes || null, false),
      () => { if (vigente()) this.guardandoRevisionDocumentos = false; }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: response => {
        if (!vigente()) return;
        this.mostrarModalRegistro(response.success === true ? 'success' : 'error', 'Comentarios internos',
          response.success === true ? 'Comentarios guardados sin enviar notificaciones.' : 'El guardado no fue confirmado.');
        this.consultarDocumentosProspecto();
      },
      error: () => {
        if (!vigente()) return;
        this.permisosPerfil12 = null;
        this.mostrarModalRegistro('error', 'Comentarios no guardados', 'Consulta nuevamente el comercio para verificar los permisos vigentes.');
        this.consultarDocumentosProspecto();
      }
    });
  }

  guardarRevisionDocumentos(finalizarDespues = false, alGuardar?: () => void): void {
    if (this.esPerfil12) { if (!finalizarDespues) this.guardarComentariosPerfil12(); return; }
    if (this.procesandoRevisionDocumental) return;
    if (this.modoContextoBff) { this.guardarRevisionBff(finalizarDespues); return; }
    if (!this.esMesaDigitalSesion || !this.habilitarMesaDigitalEdicion) return;
    const legalDocuments = this.documentosProspecto
      .map(documento => ({
        id: this.idDocumentoCargado(documento),
        status: this.estatusDocumentoParaEnvio(documento),
      }))
      .filter(documento => !!documento.id);

    if (!this.commerceID || !legalDocuments.length) return;

    this.guardandoRevisionDocumentos = true;
    this.errorDocumentosProspecto = '';
    this.operacionDocumental(() => this.documentosProspectoService.actualizarRevision({
      commerceId: this.commerceID,
      generalStatus: this.estatusGeneralParaEnvio(legalDocuments.map(documento => documento.status)),
      internalObservations: this.observacionesInternasMesaDigital.trim() || null,
      reviewedBy: this.usuarioRevision(),
      legalDocuments,
    }), () => this.guardandoRevisionDocumentos = false).subscribe({
      next: respuesta => {
        if ((respuesta as { success?: boolean } | null)?.success === false) {
          this.mostrarModalRegistro('error', 'Operación no confirmada', 'El servicio no confirmó la operación.');
          return;
        }
        this.guardandoRevisionDocumentos = false;
        if (alGuardar) {
          alGuardar();
          return;
        }
        if (!finalizarDespues) {
          this.mostrarModalRegistro('success', 'Operación exitosa', 'Borrador guardado correctamente.');
          return;
        }

        this.mostrarModalRegistro('success', 'Operación exitosa', 'Revisión guardada correctamente.');
        this.guardarCapturaNodoActual();
        const nodoGuardado = this.nodoSeleccionado;
        this.guardarLiquidacionActual();
        this.consolidarNodoActual();
        if (this.seleccionarPrimerHijoNuevo(nodoGuardado)) return;
        this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta ?? 'comercio');
      },
      error: () => {
        this.guardandoRevisionDocumentos = false;
        this.errorDocumentosProspecto = 'No fue posible guardar la revisión de documentos.';
        this.mostrarModalRegistro('error', 'No fue posible guardar', 'No fue posible guardar el borrador.');
      }
    });
  }

  alternarInfoFiscalEntidad(usarInfoEntidad: boolean): void {
    this.datosForm.controls.mismaInfoFiscalEntidad.setValue(usarInfoEntidad, { emitEvent: false });
    if (usarInfoEntidad) {
      this.copiarInfoFiscalEntidad();
      if (this.datosForm.controls.mismoDomicilio.value) {
        this.copiarDomicilioFiscal();
      }
    }
  }

  seleccionarUsuarioAcceso(prefijo: string): void {
    this.usuarioAccesoActivo = prefijo as PrefijoAccesoRegistro;
    this.actualizarValidadoresAccesosRegistro();
  }

  private nodoInicialPorNivel(nivel: string): string {
    if (nivel === 'Sub Afiliado') return 'sub-afiliado-1';
    if (nivel === 'Entidad') return 'entidad-1';
    if (nivel === 'Sucursal') return 'entidad-1-sucursal-1';
    return 'entidad-1-sucursal-1-caja-1';
  }

  private numeroParametro(valor: string | null, respaldo: number): number {
    const numero = Number(valor);
    return Number.isFinite(numero) && numero > 0 ? Math.floor(numero) : respaldo;
  }

  private correoParametro(valor: string | null): string {
    const correo = (valor ?? '').trim();
    return correo && correo.toUpperCase() !== 'ND' ? correo : '';
  }

  private inicializarEstructuraFake(): void {
    for (let entidad = 1; entidad <= this.entidades; entidad += 1) {
      const entidadId = `entidad-${entidad}`;
      this.sucursalesPorEntidad[entidadId] ??= this.sucursalesBase;
      for (let sucursal = 1; sucursal <= this.sucursalesPorEntidad[entidadId]; sucursal += 1) {
        this.cajasPorSucursal[`${entidadId}-sucursal-${sucursal}`] ??= this.cajasBase;
      }
    }
  }

  private clavePasoNodo(id: SeccionRegistro['id']): string {
    return `${this.nodoSeleccionado}:${id}`;
  }

  private numeroPasoPorSeccion(id: SeccionRegistro['id']): number {
    return this.numeroPasoRegistro(id);
  }

  private resolverSeccionVisible(preferida: SeccionRegistro['id'], actual?: SeccionRegistro['id']): SeccionRegistro['id'] {
    if (this.mostrarCapturaFinalPendiente) return preferida;
    if (this.seccionesVisibles.some(seccion => seccion.id === preferida)) return preferida;

    const inicio = actual
      ? this.secciones.findIndex(seccion => seccion.id === actual) + 1
      : this.secciones.findIndex(seccion => seccion.id === preferida) + 1;
    const siguienteVisible = this.secciones
      .slice(Math.max(inicio, 0))
      .find(seccion => this.seccionesVisibles.some(visible => visible.id === seccion.id));

    return siguienteVisible?.id ?? this.seccionesVisibles[this.seccionesVisibles.length - 1]?.id ?? 'comercio';
  }

  private guardarCapturaNodoActual(): void {
    if (this.soloConsulta) return;
    this.comercioPorNodo[this.nodoSeleccionado] = this.comercioForm.getRawValue();
    this.datosPorNodo[this.nodoSeleccionado] = this.datosForm.getRawValue();
    const accesos = this.accesosForm.getRawValue();
    if (this.accesosTieneContenido(accesos)) {
      this.accesosPorNodo[this.nodoSeleccionado] = accesos;
    } else {
      delete this.accesosPorNodo[this.nodoSeleccionado];
    }
  }

  private guardarLiquidacionActual(): void {
    const liquidacion = this.liquidacionForm.getRawValue();
    if (this.liquidacionTieneContenido(liquidacion)) {
      this.liquidacionPorNodo[this.nodoSeleccionado] = liquidacion;
    } else {
      delete this.liquidacionPorNodo[this.nodoSeleccionado];
    }
  }

  private consolidarNodoActual(): void {
    this.nodosNuevos.delete(this.nodoSeleccionado);
    this.guardarComercioLocal();
    this.guardarEstadoRegistroLocal();
    this.seccionesVisibles.forEach(seccion => {
      if (
        seccion.id === 'liquidacion'
          ? this.tieneLiquidacion(this.nodoSeleccionado)
          : seccion.id === 'accesos'
            ? this.accesosTieneContenido(this.accesosForm.getRawValue())
            : true
      ) {
        this.pasosCompletados.add(this.clavePasoNodo(seccion.id));
      }
    });
    this.actualizarModoEdicionNodo(this.nodoSeleccionado);
  }

  private seleccionarPrimerHijoNuevo(nodoId: string): boolean {
    const nodo = this.buscarNodo(this.arbol, nodoId);
    const siguiente = (nodo?.hijos ?? []).find(hijo => this.nodosNuevos.has(hijo.id));
    if (!siguiente) return false;

    this.abrirPadres(siguiente.id);
    this.seleccionarNodoPorId(siguiente.id);
    this.seccionAbierta = 'comercio';
    this.pasoActual = this.numeroPasoPorSeccion(this.seccionAbierta);
    return true;
  }

  private guardarComercioLocal(): void {
    if (this.modoContextoBff) return;
    const nodo = this.buscarNodo(this.arbol, this.nodoSeleccionado);
    const comercio = this.comercioForm.getRawValue();
    const datos = this.datosForm.getRawValue();
    const nivel = comercio.nivel as 'Sub Afiliado' | 'Entidad' | 'Sucursal' | 'Caja';
    const item = {
      idComercio: this.idFakeNodo(this.nodoSeleccionado),
      nodoId: this.nodoSeleccionado,
      nivel,
      jerarquia: this.rutaSeleccionada(),
      nombreComercial: datos.nombreComercial || nodo?.nombre || 'Nuevo comercio',
      razonSocial: datos.razonSocial || datos.nombreComercial || nodo?.nombre || 'Nuevo comercio',
      rfc: datos.rfc || this.rfcFake(this.nodoSeleccionado),
      correo: datos.correoComercial || datos.correo || '',
      telefono: datos.telefonoComercial || datos.telefono || '',
      estatus: 'Activo',
      tieneInferiores: (nodo?.hijos?.length ?? 0) > 0,
      cuentaLiquidacion: this.tieneLiquidacion(this.nodoSeleccionado)
    };

    try {
      const actuales = JSON.parse(localStorage.getItem(this.comerciosLocalesKey) || '[]') as Array<typeof item>;
      const sinDuplicado = actuales.filter(actual => actual.idComercio !== item.idComercio);
      localStorage.setItem(this.comerciosLocalesKey, JSON.stringify([...sinDuplicado, item]));
    } catch {
      localStorage.setItem(this.comerciosLocalesKey, JSON.stringify([item]));
    }
  }

  private guardarEstadoRegistroLocal(): void {
    if (this.modoContextoBff) return;
    const estado = {
      entidades: this.entidades,
      referenciadores: this.referenciadores,
      sucursalesBase: this.sucursalesBase,
      cajasBase: this.cajasBase,
      sucursalesPorEntidad: this.sucursalesPorEntidad,
      cajasPorSucursal: this.cajasPorSucursal,
      comercioPorNodo: this.comercioPorNodo,
      datosPorNodo: this.datosPorNodo,
      accesosPorNodo: this.accesosPorNodo,
      liquidacionPorNodo: this.liquidacionPorNodo
    };

    localStorage.setItem(this.registroLocalKey, JSON.stringify(estado));
  }

  private cargarEstadoRegistroLocal(): void {
    try {
      const estado = JSON.parse(localStorage.getItem(this.registroLocalKey) || 'null') as Partial<{
        entidades: number;
        referenciadores: number;
        sucursalesBase: number;
        cajasBase: number;
        sucursalesPorEntidad: Record<string, number>;
        cajasPorSucursal: Record<string, number>;
        comercioPorNodo: Record<string, ReturnType<RegistroClienteComponent['comercioForm']['getRawValue']>>;
        datosPorNodo: Record<string, ReturnType<RegistroClienteComponent['datosForm']['getRawValue']>>;
        accesosPorNodo: Record<string, ReturnType<RegistroClienteComponent['accesosForm']['getRawValue']>>;
        liquidacionPorNodo: Record<string, ReturnType<RegistroClienteComponent['liquidacionForm']['getRawValue']>>;
      }> | null;
      if (!estado) return;

      this.entidades = Math.max(this.entidades, Number(estado.entidades) || this.entidades);
      this.referenciadores = Math.max(this.referenciadores, Number(estado.referenciadores) || this.referenciadores);
      this.sucursalesBase = Math.max(this.sucursalesBase, Number(estado.sucursalesBase) || this.sucursalesBase);
      this.cajasBase = Math.max(this.cajasBase, Number(estado.cajasBase) || this.cajasBase);
      this.sucursalesPorEntidad = { ...this.sucursalesPorEntidad, ...(estado.sucursalesPorEntidad ?? {}) };
      this.cajasPorSucursal = { ...this.cajasPorSucursal, ...(estado.cajasPorSucursal ?? {}) };
      this.comercioPorNodo = { ...this.comercioPorNodo, ...(estado.comercioPorNodo ?? {}) };
      this.datosPorNodo = { ...this.datosPorNodo, ...(estado.datosPorNodo ?? {}) };
      const accesosGuardados = Object.fromEntries(
        Object.entries(estado.accesosPorNodo ?? {}).filter(([, accesos]) => this.accesosTieneContenido(accesos))
      ) as Record<string, ReturnType<RegistroClienteComponent['accesosForm']['getRawValue']>>;
      this.accesosPorNodo = { ...this.accesosPorNodo, ...accesosGuardados };
      this.liquidacionPorNodo = { ...this.liquidacionPorNodo, ...(estado.liquidacionPorNodo ?? {}) };
    } catch {
      return;
    }
  }

  private cargarCapturaNodo(nodoId: string): void {
    const comercio = this.comercioPorNodo[nodoId];
    const datos = this.datosPorNodo[nodoId];
    const accesos = this.accesosPorNodo[nodoId];
    const liquidacion = this.liquidacionPorNodo[nodoId];
    if (comercio) this.comercioForm.patchValue(comercio, { emitEvent: false });
    if (!this.nodosNuevos.has(nodoId)) {
      this.datosForm.reset();
      const datosBase = this.nodeIDEdicion ? this.datosNodoEditado(nodoId) : this.datosFakeNodo(nodoId);
      this.datosForm.patchValue({ ...datosBase, ...this.valoresConContenido(datos) }, { emitEvent: false });
    } else if (datos) {
      this.datosForm.patchValue(datos, { emitEvent: false });
    } else {
      this.datosForm.reset();
    }
    if (accesos) {
      this.accesosForm.patchValue(accesos, { emitEvent: false });
    } else {
      this.accesosForm.reset();
    }
    this.liquidacionForm.reset({
      cuentaFueraRed: this.nodeIDEdicion ? '' : 'otros-bancos',
      digitoVerificador: '',
      tipoPersonaBeneficiario: 'fisica',
      beneficiarioIgualComercio: false,
      nombreBeneficiario: '',
      apellidoPaternoBeneficiario: '',
      apellidoMaternoBeneficiario: '',
      correoBeneficiario: '',
      direccionBeneficiario: '',
      rfcBeneficiario: '',
      actividadBeneficiario: '',
      giroBeneficiario: '',
      tipoCuenta: '',
      cuentaClabe: '',
      nombreBanco: '',
      direccionBanco: '',
      telefonoBanco: '',
      emailBanco: ''
    }, { emitEvent: false });
    if (liquidacion) this.liquidacionForm.patchValue(liquidacion, { emitEvent: false });
    this.actualizarModoEdicionNodo(nodoId);
    this.actualizarValidadoresDatos();
  }

  private crearEntidad(numero: number): NodoRegistro {
    const entidadId = `entidad-${numero}`;
    const sucursales = this.sucursalesPorEntidad[entidadId] ?? 1;
    return {
      id: entidadId,
      nombre: this.nombreNodoGuardado(entidadId) || (numero === 1 ? 'Entidad Financiera México' : numero === 2 ? 'Entidad Financiera Occidente' : `Entidad ${String(numero).padStart(2, '0')}`),
      nivel: 'entidad',
      hijos: Array.from({ length: sucursales }, (_, index) => this.crearSucursal(entidadId, index + 1))
    };
  }

  private crearReferenciador(numero: number): NodoRegistro {
    return {
      id: `referenciador-${numero}`,
      nombre: `Referenciador ${String(numero).padStart(2, '0')}`,
      nivel: 'referenciador'
    };
  }

  private crearSucursal(entidadId: string, numero: number): NodoRegistro {
    const sucursalId = `${entidadId}-sucursal-${numero}`;
    this.cajasPorSucursal[sucursalId] ??= this.cajasBase;
    return {
      id: sucursalId,
      nombre: this.nombreNodoGuardado(sucursalId) || this.nombreSucursalFake(entidadId, numero),
      nivel: 'sucursal',
      hijos: Array.from({ length: this.cajasPorSucursal[sucursalId] ?? 1 }, (_, index) => ({
        id: `${sucursalId}-caja-${index + 1}`,
        nombre: this.nombreNodoGuardado(`${sucursalId}-caja-${index + 1}`) || `Caja ${String(index + 1).padStart(2, '0')}`,
        nivel: 'caja' as NivelNodo
      }))
    };
  }

  private nombreNodoGuardado(nodoId: string): string {
    const datos = this.datosPorNodo[nodoId];
    const comercio = this.comercioPorNodo[nodoId];
    return `${datos?.nombreComercial || datos?.razonSocial || comercio?.tipoComercio || ''}`.trim();
  }

  private seleccionarNodoPorId(id: string): void {
    const nodo = this.buscarNodo(this.arbol, id);
    if (nodo) this.seleccionarNodo(nodo);
  }

  private abrirPadres(id: string): void {
    const partes = id.split('-');
    this.nodosColapsados.delete('sub-afiliado-1');
    if (partes[0] === 'entidad') {
      this.nodosColapsados.delete(`entidad-${partes[1]}`);
    }
    if (partes.includes('sucursal')) {
      this.nodosColapsados.delete(`entidad-${partes[1]}-sucursal-${partes[3]}`);
    }
  }

  private actualizarModoEdicionNodo(nodoId: string): void {
    const puedeEditarTodo = this.esMesaDigitalSesion;
    const opciones = { emitEvent: false };

    if (puedeEditarTodo) {
      this.comercioForm.enable(opciones);
      this.datosForm.enable(opciones);
      this.accesosForm.disable(opciones);
      this.comercioForm.controls.nivel.disable(opciones);
    } else {
      this.comercioForm.disable(opciones);
      this.datosForm.disable(opciones);
      this.accesosForm.disable(opciones);
    }

    if (this.nodeIDEdicion && !this.editandoDatosNodo) this.datosForm.disable(opciones);
    else if (puedeEditarTodo && this.editandoDatosNodo) this.datosForm.enable(opciones);

    this.liquidacionForm.disable(opciones);
  }

  tieneLiquidacion(nodoId: string): boolean {
    return this.liquidacionTieneContenido(this.liquidacionPorNodo[nodoId]);
  }

  private liquidacionTieneContenido(liquidacion: ReturnType<typeof this.liquidacionForm.getRawValue> | undefined): boolean {
    if (!liquidacion) return false;

    return [
      liquidacion.digitoVerificador,
      liquidacion.nombreBeneficiario,
      liquidacion.apellidoPaternoBeneficiario,
      liquidacion.apellidoMaternoBeneficiario,
      liquidacion.correoBeneficiario,
      liquidacion.direccionBeneficiario,
      liquidacion.rfcBeneficiario,
      liquidacion.actividadBeneficiario,
      liquidacion.giroBeneficiario,
      liquidacion.tipoCuenta,
      liquidacion.cuentaClabe,
      liquidacion.nombreBanco,
      liquidacion.direccionBanco,
      liquidacion.telefonoBanco,
      liquidacion.emailBanco
    ].some(valor => `${valor ?? ''}`.trim() !== '');
  }

  private datosFakeNodo(nodoId: string): Partial<ReturnType<typeof this.datosForm.getRawValue>> {
    const nodo = this.buscarNodo(this.arbol, nodoId);
    const registro = this.registroFakePorNodo(nodoId);
    const nombre = registro.nombreComercial || nodo?.nombre || this.comercioSeleccionado.nombreComercial;
    const slug = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '.').replace(/(^\.|\.$)/g, '');
    return {
      nombreComercial: nombre,
      razonSocial: registro.razonSocial || `${nombre} SA de CV`,
      rfc: registro.rfc || this.rfcFake(nodoId),
      regimenFiscal: '601 - General de Ley Personas Morales',
      giroComercial: 'Servicios financieros',
      descripcionGiro: 'Servicios de pago y comercio',
      mcc: '6012',
      tipoPersona: 'Jurídica',
      correo: registro.correo || `${slug || 'comercio'}@subnorte.com`,
      telefono: registro.telefono || '5510000000',
      departamento: 'Bogotá D.C.',
      ciudad: 'Bogotá',
      direccionComercial: 'Avenida Principal 100, Centro',
      codigoPostal: '50000',
      tipoVialidad: 'Avenida',
      nombreVialidad: 'Principal',
      numeroExterior: '100',
      numeroInterior: '1',
      colonia: 'Centro',
      localidad: 'Toluca',
      municipio: 'Toluca',
      entidadFederativa: 'Estado de México',
      entreCalle: 'Independencia',
      yCalle: 'Reforma',
      nombreRepresentante: 'Representante',
      apellidoPaternoRepresentante: 'Legal',
      apellidoMaternoRepresentante: 'Kashpay',
      calleRepresentante: 'Avenida Principal',
      numeroExteriorRepresentante: '100',
      numeroInteriorRepresentante: '1',
      codigoPostalRepresentante: '50000',
      coloniaRepresentante: 'Centro',
      municipioRepresentante: 'Toluca',
      estadoRepresentante: 'Estado de México',
      correoRepresentante: `representante.${slug || 'comercio'}@subnorte.com`,
      telefonoRepresentante: '5512345678',
      telefonoAdicionalRepresentante: '5598765432',
      correoComercial: registro.correo || `${slug || 'comercio'}@subnorte.com`,
      telefonoComercial: registro.telefono || '5510000000',
      codigoPostalComercial: '50000',
      tipoVialidadComercial: 'Avenida',
      nombreVialidadComercial: 'Principal',
      numeroExteriorComercial: '100',
      numeroInteriorComercial: '1',
      coloniaComercial: 'Centro',
      localidadComercial: 'Toluca',
      municipioComercial: 'Toluca',
      entidadFederativaComercial: 'Estado de México',
      entreCalleComercial: 'Independencia',
      yCalleComercial: 'Reforma'
    };
  }

  private datosNodoEditado(nodoId: string): Partial<ReturnType<typeof this.datosForm.getRawValue>> {
    if (nodoId !== this.nodeIDEdicion) return {};

    return {
      nombreComercial: this.comercioSeleccionado.nombreComercial,
      razonSocial: this.comercioSeleccionado.nombreComercial,
      rfc: this.comercioSeleccionado.rfc,
      correo: this.comercioSeleccionado.correo,
      telefono: this.comercioSeleccionado.telefono,
      correoComercial: this.comercioSeleccionado.correo,
      telefonoComercial: this.comercioSeleccionado.telefono
    };
  }

  private copiarDomicilioFiscal(): void {
    const datos = this.datosForm.getRawValue();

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
      entreCalleComercial: datos.entreCalle,
      yCalleComercial: datos.yCalle
    }, { emitEvent: false });
  }

  private copiarInfoFiscalEntidad(): void {
    const entidadId = this.entidadPadreId(this.nodoSeleccionado);
    if (!entidadId) return;

    const datosEntidad = {
      ...this.datosFakeNodo(entidadId),
      ...this.valoresConContenido(this.datosPorNodo[entidadId])
    };

    this.datosForm.patchValue({
      rfc: datosEntidad.rfc,
      razonSocial: datosEntidad.razonSocial,
      nombreComercial: datosEntidad.nombreComercial,
      regimenFiscal: datosEntidad.regimenFiscal,
      giroComercial: datosEntidad.giroComercial,
      descripcionGiro: datosEntidad.descripcionGiro,
      mcc: datosEntidad.mcc,
      tipoPersona: datosEntidad.tipoPersona,
      correo: datosEntidad.correo,
      telefono: datosEntidad.telefono,
      departamento: datosEntidad.departamento,
      ciudad: datosEntidad.ciudad,
      direccionComercial: datosEntidad.direccionComercial,
      codigoPostal: datosEntidad.codigoPostal,
      tipoVialidad: datosEntidad.tipoVialidad,
      nombreVialidad: datosEntidad.nombreVialidad,
      numeroExterior: datosEntidad.numeroExterior,
      numeroInterior: datosEntidad.numeroInterior,
      colonia: datosEntidad.colonia,
      localidad: datosEntidad.localidad,
      municipio: datosEntidad.municipio,
      entidadFederativa: datosEntidad.entidadFederativa,
      entreCalle: datosEntidad.entreCalle,
      yCalle: datosEntidad.yCalle
    }, { emitEvent: false });
  }

  private entidadPadreId(nodoId: string): string {
    const match = nodoId.match(/^(entidad-\d+)/);
    return match?.[1] ?? '';
  }

  private valoresConContenido<T extends Record<string, unknown>>(valores: T | undefined): Partial<T> {
    if (!valores) return {};

    return Object.fromEntries(
      Object.entries(valores).filter(([, valor]) => {
        if (typeof valor === 'string') return valor.trim() !== '';
        return valor !== null && valor !== undefined;
      })
    ) as Partial<T>;
  }

  private accesosTieneContenido(accesos: ReturnType<typeof this.accesosForm.getRawValue>): boolean {
    return Object.entries(accesos).some(([campo, valor]) => {
      if (campo === 'modoReserva') return typeof valor === 'string' && valor.trim() !== '' && valor !== 'NINGUNO';
      if (campo === 'tieneSupervisor') return typeof valor === 'string' && valor.trim() !== '' && valor !== 'si';
      if (campo === 'cajasTPV') return typeof valor === 'string' && valor.trim() !== '' && valor !== '1';
      if (typeof valor === 'string') return valor.trim() !== '';
      return Boolean(valor);
    });
  }

  private accesosFakeNodo(nodoId: string): Partial<ReturnType<typeof this.accesosForm.getRawValue>> {
    const registro = this.registroFakePorNodo(nodoId);
    const nombre = registro.nombreComercial || this.buscarNodo(this.arbol, nodoId)?.nombre || 'Comercio';
    const slug = nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '.').replace(/(^\.|\.$)/g, '');

    return {
      modoReserva: 'NINGUNO',
      reservaSplit: '',
      adminNombre: 'Administrador',
      adminPaterno: 'Principal',
      adminMaterno: 'Kashpay',
      adminCorreo: `admin.${slug || 'comercio'}@subnorte.com`,
      adminConfirmarCorreo: `admin.${slug || 'comercio'}@subnorte.com`,
      adminTelefono: '5512345678',
      facNombre: 'Administrador',
      facPaterno: 'FAC',
      facMaterno: 'Kashpay',
      facCorreo: `fac.${slug || 'comercio'}@subnorte.com`,
      facConfirmarCorreo: `fac.${slug || 'comercio'}@subnorte.com`,
      facTelefono: '5512345678',
      tktNombre: 'Administrador',
      tktPaterno: 'TKT',
      tktMaterno: 'Kashpay',
      tktCorreo: `tkt.${slug || 'comercio'}@subnorte.com`,
      tktConfirmarCorreo: `tkt.${slug || 'comercio'}@subnorte.com`,
      tktTelefono: '5512345678',
      controladorNombre: 'Controlador',
      controladorPaterno: 'Recursos',
      controladorMaterno: 'Kashpay',
      controladorCorreo: `controlador.${slug || 'comercio'}@subnorte.com`,
      controladorConfirmarCorreo: `controlador.${slug || 'comercio'}@subnorte.com`,
      controladorTelefono: '5512345678',
      supervisorNombre: 'Supervisor',
      supervisorPaterno: 'Terminales',
      supervisorMaterno: 'Kashpay',
      supervisorCorreo: `supervisor.${slug || 'comercio'}@subnorte.com`,
      supervisorConfirmarCorreo: `supervisor.${slug || 'comercio'}@subnorte.com`,
      supervisorTelefono: '5512345678',
      perfilReservaNombre: 'Reserva',
      perfilReservaPaterno: 'Operativa',
      perfilReservaMaterno: 'Kashpay',
      perfilReservaCorreo: `reserva.${slug || 'comercio'}@subnorte.com`,
      perfilReservaConfirmarCorreo: `reserva.${slug || 'comercio'}@subnorte.com`,
      perfilReservaTelefono: '5598765432',
      cajasTPV: String(this.buscarNodo(this.arbol, nodoId)?.nivel === 'caja' ? 1 : this.cajasBase),
      tieneSupervisor: 'si',
      pinAdministrador: '1234',
      pinCorreo: `pin.${slug || 'comercio'}@subnorte.com`,
      pinConfirmarCorreo: `pin.${slug || 'comercio'}@subnorte.com`,
      pinContrasena: 'PinTemp123'
    };
  }

  private documentosDesdeRespuesta(respuesta: unknown): DocumentoProspectoApi[] {
    if (!respuesta) return [];
    if (Array.isArray(respuesta)) return respuesta.filter(this.esDocumentoProspecto);
    if (typeof respuesta !== 'object') return [];

    const data = respuesta as DocumentosProspectoResponse;
    if (Array.isArray(data.legalDocuments)) return data.legalDocuments;
    if (Array.isArray(data.documents)) return data.documents;
    if (Array.isArray(data.data)) return data.data;
    if (data.data && typeof data.data === 'object' && Array.isArray(data.data.documents)) {
      return data.data.documents;
    }

    return [];
  }

  private esDocumentoProspecto(valor: unknown): valor is DocumentoProspectoApi {
    return !!valor && typeof valor === 'object';
  }

  private documentoRequeridoDesdeProspecto(documentoProspecto: DocumentoProspectoApi, index: number): DocumentoRequerido {
    if (this.modoContextoBff) {
      const status = documentoProspecto.status;
      const reconocido = status === 'APPROVED' || status === 'REJECTED' || status === 'IN_REVIEW';
      return { numero: 100 + index, obligatorio: false,
        nombre: typeof documentoProspecto['name'] === 'string' && documentoProspecto['name'].trim()
          ? documentoProspecto['name'] : 'Nombre no disponible',
        archivoId: String(documentoProspecto['ref']),
        archivoNombre: typeof documentoProspecto['name'] === 'string' ? documentoProspecto['name'] : undefined,
        archivoUrl: this.contextoService.archivoNodoUrl(this.contextoBff?.commerce.ref || '', this.nodoSeleccionado, String(documentoProspecto['ref'])),
        estado: reconocido ? this.traducirEstatusDocumento(status) : status || 'No disponible',
        estatusRevision: reconocido ? status : undefined };
    }
    const nombre = this.nombreDocumentoDesdeProspecto(documentoProspecto);
    const documentoCatalogo = this.documentoCatalogoDesdeProspecto(documentoProspecto, nombre);

    return {
      numero: documentoCatalogo?.numero ?? 100 + index,
      nombre: this.modoContextoBff ? nombre : documentoCatalogo?.nombre ?? nombre,
      obligatorio: documentoCatalogo?.obligatorio ?? false,
      archivoNombre: this.nombreDocumentoCargado(documentoCatalogo ?? { numero: 100 + index, nombre, obligatorio: false }, documentoProspecto),
      archivoUrl: this.modoContextoBff ? this.contextoService.archivoNodoUrl(this.contextoBff?.commerce.ref || '',
        this.nodoSeleccionado, String(documentoProspecto['ref'] || '')) : this.urlDocumentoCargado(documentoProspecto),
      archivoId: this.modoContextoBff ? String(documentoProspecto['ref'] || '') : this.idDocumentoCargado(documentoProspecto),
      s3Key: this.s3KeyDocumentoCargado(documentoProspecto),
      tipoArchivo: this.tipoDocumentoCargado(documentoProspecto),
      estado: this.estadoDocumentoCargado(documentoProspecto),
      estatusRevision: this.estatusRevisionDocumento(documentoProspecto),
    };
  }

  private documentoCatalogoDesdeProspecto(documentoProspecto: DocumentoProspectoApi, nombre: string): DocumentoRequerido | undefined {
    const sufijo = this.sufijoDocumentoDesdeS3Key(
      this.s3KeyDocumentoCargado(documentoProspecto) || documentoProspecto.fileName || nombre
    );
    const numeroPorSufijo: Record<string, number> = {
      COMP_DOM: 1,
      CONS: 10,
      ACTA_CONST: 2,
      ACTA_CONS: 2,
      INE: 3,
      ID_PROP: 3,
      CONT: 4,
      CONTRATO: 4,
      IMGE: 5,
      IMG_FRENTE: 5,
      IMGI: 6,
      IMG_INTERIOR: 6,
      IMGI2: 7,
      IMGI_2: 7,
      IMG_INTERIOR_2: 7,
      ESCRITURAS: 8,
      ESCRI: 8,
      PODER_REP: 9,
      PODER: 9,
      CSF: 10,
      CONST_SIT_FISCAL: 10,
      EFIRMA: 11,
      E_FIRMA: 11,
      ID_REP: 12,
      INERL: 12,
      ID_TERCERO: 13,
      INETER: 13,
      CARATULA_EDO_CTA: 14,
      CAR_EST_CTA: 14,
      CARTA_LIQUIDACION: 15,
      CARTA_LIQ: 15,
    };

    const numero = DOCUMENTOS_ADICIONALES.find(documento => documento.sufijo === sufijo || documento.sufijo === documentoProspecto.documentType)?.numero ?? numeroPorSufijo[sufijo];
    if (numero) return this.documentos.find(documento => documento.numero === numero);

    const nombreNormalizado = this.normalizarTexto(nombre);
    return this.documentos.find(documento => {
      const catalogoNormalizado = this.normalizarTexto(documento.nombre);
      return nombreNormalizado.includes(catalogoNormalizado) || catalogoNormalizado.includes(nombreNormalizado);
    });
  }

  private nombreDocumentoDesdeProspecto(documentoProspecto: DocumentoProspectoApi): string {
    const nombre = documentoProspecto.documentName || documentoProspecto.name || documentoProspecto.fileName || documentoProspecto.originalName;
    if (typeof nombre === 'string' && nombre.trim()) return nombre;

    if (this.modoContextoBff) return 'Nombre no disponible';
    const s3Key = typeof documentoProspecto.s3Key === 'string' ? documentoProspecto.s3Key : '';
    const sufijo = this.sufijoDocumentoDesdeS3Key(s3Key);
    const nombresPorSufijo: Record<string, string> = {
      COMP_DOM: 'Comprobante de domicilio',
      CONS: 'Constancia Situación Fiscal',
      ACTA_CONST: 'Acta Constitutiva',
      INE: 'Identificación Oficial del Propietario',
      IMGE: 'Imagen Frente',
      IMGI: 'Imagen Interior',
      IMGI2: 'Imagen Interior 2 del comercio',
      CONT: 'Contrato',
      CSF: 'Constancia Situación Fiscal',
      EFIRMA: 'E-Firma',
      ID_REP: 'Identificación Oficial del Representante Legal',
      CAR_EST_CTA: 'Carátula de Estado de Cuenta',
      CARTA_LIQ: 'Carta de Pago a Participantes',
    };

    return DOCUMENTOS_ADICIONALES.find(documento => documento.sufijo === sufijo)?.nombre ?? nombresPorSufijo[sufijo] ?? this.nombreArchivoDesdeS3Key(s3Key) ?? 'Documento del comercio';
  }

  private sufijoDocumentoDesdeS3Key(s3Key: string): string {
    const archivo = this.nombreArchivoDesdeS3Key(s3Key) ?? '';
    const sinExtension = archivo.replace(/\.[^.]+$/, '');
    const partes = sinExtension.split('_');
    return partes.slice(1).join('_').toUpperCase();
  }

  private nombreArchivoDesdeS3Key(s3Key: string): string | undefined {
    const archivo = s3Key.split('/').pop()?.trim();
    return archivo || undefined;
  }

  private documentoProspectoPara(documento: DocumentoRequerido): DocumentoProspectoApi | undefined {
    const numeroDocumento = String(documento.numero);
    const nombreDocumento = this.normalizarTexto(documento.nombre);

    return this.documentosProspecto.find(documentoProspecto => {
      const id = String(documentoProspecto.documentID ?? documentoProspecto.documentId ?? documentoProspecto.id ?? '');
      const nombre = this.normalizarTexto(
        documentoProspecto.documentName
        || documentoProspecto.name
        || documentoProspecto.fileName
        || documentoProspecto.originalName
        || this.nombreDocumentoDesdeProspecto(documentoProspecto)
        || ''
      );

      return id === numeroDocumento || (!!nombre && (nombre.includes(nombreDocumento) || nombreDocumento.includes(nombre)));
    });
  }

  private nombreDocumentoCargado(documento: DocumentoRequerido, documentoProspecto?: DocumentoProspectoApi): string {
    const nombre = documentoProspecto?.fileName
      || documentoProspecto?.originalName
      || documentoProspecto?.documentName
      || documentoProspecto?.name
      || (typeof documentoProspecto?.s3Key === 'string' ? this.nombreArchivoDesdeS3Key(documentoProspecto.s3Key) : undefined);

    if (typeof nombre === 'string' && nombre.trim()) return nombre;

    return `${documento.nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') || 'documento'}-${this.contextoSeleccionado.idComercio || this.nodoSeleccionado}.pdf`;
  }

  private urlDocumentoCargado(documentoProspecto?: DocumentoProspectoApi): string {
    const url = documentoProspecto?.url || documentoProspecto?.fileUrl || documentoProspecto?.path;
    return typeof url === 'string' ? url : '';
  }

  private idDocumentoCargado(documentoProspecto?: DocumentoProspectoApi): string {
    const id = documentoProspecto?.documentID ?? documentoProspecto?.documentId ?? documentoProspecto?.id;
    return id === undefined || id === null ? '' : String(id);
  }

  private tipoDocumentoCargado(documentoProspecto?: DocumentoProspectoApi): string {
    const tipo = documentoProspecto?.documentType;
    return typeof tipo === 'string' ? tipo : '';
  }

  private s3KeyDocumentoCargado(documentoProspecto?: DocumentoProspectoApi): string {
    const s3Key = documentoProspecto?.s3Key;
    return typeof s3Key === 'string' ? s3Key : '';
  }

  private estadoDocumentoCargado(documentoProspecto?: DocumentoProspectoApi): string {
    const estado = documentoProspecto?.status || documentoProspecto?.documentStatus;
    return this.traducirEstatusDocumento(estado);
  }

  private estatusRevisionDocumento(documentoProspecto?: DocumentoProspectoApi): EstatusDocumentoProspecto {
    const estado = documentoProspecto?.status || documentoProspecto?.documentStatus;
    if (estado === 'APPROVED' || estado === 'REJECTED' || estado === 'IN_REVIEW') return estado;
    return 'IN_REVIEW';
  }

  private traducirEstatusDocumento(estado?: string): string {
    if (estado === 'APPROVED') return 'Aprobado';
    if (estado === 'REJECTED') return 'Rechazado';
    if (estado === 'IN_REVIEW') return 'En revisión';
    return 'Subido';
  }

  private estatusDocumentoParaEnvio(documento: DocumentoProspectoApi): EstatusDocumentoProspecto {
    const estado = documento.status || documento.documentStatus;
    if (estado === 'APPROVED' || estado === 'REJECTED' || estado === 'IN_REVIEW') return estado;
    return 'IN_REVIEW';
  }

  private estatusGeneralParaEnvio(estatusDocumentos: EstatusDocumentoProspecto[]): EstatusDocumentoProspecto {
    if (estatusDocumentos.some(estado => estado === 'REJECTED')) return 'REJECTED';
    if (estatusDocumentos.length && estatusDocumentos.every(estado => estado === 'APPROVED')) return 'APPROVED';
    return 'IN_REVIEW';
  }

  private usuarioRevision(): string {
    return this.sesionPortal.getSessionValue('mail') || this.sesionPortal.getSessionValue('userName') || '';
  }

  private normalizarTexto(valor?: string): string {
    return (valor || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim()
      .toUpperCase();
  }

  private idFakeNodo(nodoId: string): string {
    const registro = this.registroFakePorNodo(nodoId);
    if (registro.idComercio) return registro.idComercio;
    const total = Array.from(nodoId).reduce((acum, letra) => acum + letra.charCodeAt(0), 0);
    return `COM-${String(12000 + total).padStart(8, '0')}`;
  }

  private registroFakePorNodo(nodoId: string): Partial<typeof this.comercioSeleccionado & { razonSocial: string; idComercio: string }> {
    const registros: Record<string, Partial<typeof this.comercioSeleccionado & { razonSocial: string; idComercio: string }>> = {
      'sub-afiliado-1': { idComercio: 'COM-00012842', nivel: 'Sub Afiliado', nombreComercial: 'Sub Afiliado Norte', razonSocial: 'Sub Afiliado Norte SA de CV', rfc: 'SAN010101AA1', correo: 'holding@subnorte.com', telefono: '5510000000' },
      'entidad-1': { idComercio: 'COM-00012843', nivel: 'Entidad', nombreComercial: 'Entidad Financiera México', razonSocial: 'Entidad Financiera México SA', rfc: 'EFM010101BB2', correo: 'entidad01@subnorte.com', telefono: '5510000101' },
      'entidad-2': { idComercio: 'COM-00012839', nivel: 'Entidad', nombreComercial: 'Entidad Financiera Occidente', razonSocial: 'Entidad Financiera Occidente SA', rfc: 'EFO010101CC3', correo: 'entidad02@subnorte.com', telefono: '5510000202' },
      'entidad-1-sucursal-1': { idComercio: 'COM-00012844', nivel: 'Sucursal', nombreComercial: 'Sucursal Toluca Centro', razonSocial: 'Sucursal Toluca Centro SA', rfc: 'STC010101DD4', correo: 'sucursal01.e1@subnorte.com', telefono: '5511010001' },
      'entidad-1-sucursal-2': { idComercio: 'COM-00012840', nivel: 'Sucursal', nombreComercial: 'Sucursal Metepec', razonSocial: 'Sucursal Metepec SA', rfc: 'SME010101EE5', correo: 'sucursal02.e1@subnorte.com', telefono: '5511010002' },
      'entidad-1-sucursal-3': { idComercio: 'COM-00012836', nivel: 'Sucursal', nombreComercial: 'Sucursal Zinacantepec', razonSocial: 'Sucursal Zinacantepec SA', rfc: 'SZI010101FF6', correo: 'sucursal03.e1@subnorte.com', telefono: '5511010003' },
      'entidad-2-sucursal-1': { idComercio: 'COM-00012846', nivel: 'Sucursal', nombreComercial: 'Sucursal Guadalajara Centro', razonSocial: 'Sucursal Guadalajara Centro SA', rfc: 'SGC010101GG7', correo: 'sucursal01.e2@subnorte.com', telefono: '5511020001' },
      'entidad-2-sucursal-2': { idComercio: 'COM-00012847', nivel: 'Sucursal', nombreComercial: 'Sucursal Zapopan', razonSocial: 'Sucursal Zapopan SA', rfc: 'SZA010101HH8', correo: 'sucursal02.e2@subnorte.com', telefono: '5511020002' },
      'entidad-2-sucursal-3': { idComercio: 'COM-00012848', nivel: 'Sucursal', nombreComercial: 'Sucursal Tlaquepaque', razonSocial: 'Sucursal Tlaquepaque SA', rfc: 'STL010101II9', correo: 'sucursal03.e2@subnorte.com', telefono: '5511020003' },
      'entidad-1-sucursal-1-caja-1': { idComercio: 'COM-00012845', nivel: 'Caja', nombreComercial: 'Caja 01 Toluca Centro', razonSocial: 'Caja 01 Toluca Centro SA', rfc: 'C1T010101JJ1', correo: 'caja01.s1e1@subnorte.com', telefono: '5512010101' },
      'entidad-1-sucursal-1-caja-2': { idComercio: 'COM-00012841', nivel: 'Caja', nombreComercial: 'Caja 02 Toluca Centro', razonSocial: 'Caja 02 Toluca Centro SA', rfc: 'C2T010101KK2', correo: 'caja02.s1e1@subnorte.com', telefono: '5512010102' },
      'entidad-1-sucursal-2-caja-1': { idComercio: 'COM-00012837', nivel: 'Caja', nombreComercial: 'Caja 01 Metepec', razonSocial: 'Caja 01 Metepec SA', rfc: 'C1M010101LL3', correo: 'caja01.s2e1@subnorte.com', telefono: '5512010201' }
    };
    return registros[nodoId] ?? {};
  }

  private nombreSucursalFake(entidadId: string, numero: number): string {
    if (entidadId === 'entidad-1') {
      if (numero === 1) return 'Sucursal Toluca Centro';
      if (numero === 2) return 'Sucursal Metepec';
      if (numero === 3) return 'Sucursal Zinacantepec';
    }
    if (entidadId === 'entidad-2') {
      if (numero === 1) return 'Sucursal Guadalajara Centro';
      if (numero === 2) return 'Sucursal Zapopan';
      if (numero === 3) return 'Sucursal Tlaquepaque';
    }
    return `Sucursal ${String(numero).padStart(2, '0')}`;
  }

  private rfcFake(nodoId: string): string {
    const limpio = nodoId.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 9).padEnd(9, 'X');
    return `${limpio}A1`;
  }

  private buscarRuta(nodos: NodoRegistro[], id: string, ruta: string[] = []): string[] {
    for (const nodo of nodos) {
      const nuevaRuta = [...ruta, nodo.nombre];
      if (nodo.id === id) return nuevaRuta;
      const encontrada = this.buscarRuta(nodo.hijos ?? [], id, nuevaRuta);
      if (encontrada.length) return encontrada;
    }
    return [];
  }

  private buscarRutaConNivel(nodos: NodoRegistro[], id: string, ruta: string[] = []): string[] {
    for (const nodo of nodos) {
      const nuevaRuta = [...ruta, `${this.nombreNivelNodo(nodo.nivel)} - ${nodo.nombre}`];
      if (nodo.id === id) return nuevaRuta;
      const encontrada = this.buscarRutaConNivel(nodo.hijos ?? [], id, nuevaRuta);
      if (encontrada.length) return encontrada;
    }
    return [];
  }

  private buscarNodo(nodos: NodoRegistro[], id: string): NodoRegistro | undefined {
    for (const nodo of nodos) {
      if (nodo.id === id) return nodo;
      const encontrado = this.buscarNodo(nodo.hijos ?? [], id);
      if (encontrado) return encontrado;
    }
    return undefined;
  }

  private actualizarValidadoresDatos(): void {
    const activos = new Set(this.camposDatosGenerales);
    Object.values(this.datosForm.controls).forEach(control => control.clearValidators());
    this.camposDatosGenerales.forEach(campo => {
      const control = this.datosForm.get(campo);
      if (control && !['numeroExterior', 'numeroInterior', 'entreCalle', 'yCalle'].includes(campo)) control.setValidators([Validators.required]);
    });
    ['codigoPostalComercial', 'tipoVialidadComercial', 'nombreVialidadComercial', 'coloniaComercial', 'localidadComercial', 'municipioComercial', 'entidadFederativaComercial'].forEach(campo => this.datosForm.get(campo)?.setValidators([Validators.required]));
    this.datosForm.controls.correoComercial.setValidators([Validators.email]);
    this.datosForm.controls.telefonoComercial.clearValidators();
    Object.entries(this.datosForm.controls).forEach(([nombre, control]) => {
      if (!activos.has(nombre) && nombre === 'correo') control.setValidators([Validators.email]);
      control.updateValueAndValidity({ emitEvent: false });
    });
  }

  private actualizarValidadoresBeneficiario(tipo: TipoPersonaBeneficiario): void {
    const paterno = this.liquidacionForm.controls.apellidoPaternoBeneficiario;
    const materno = this.liquidacionForm.controls.apellidoMaternoBeneficiario;
    paterno.setValidators(tipo === 'fisica' ? [Validators.required] : []);
    materno.setValidators(tipo === 'fisica' ? [Validators.required] : []);
    paterno.updateValueAndValidity({ emitEvent: false });
    materno.updateValueAndValidity({ emitEvent: false });
    this.liquidacionForm.controls.actividadBeneficiario.setValidators(tipo === 'fisica' ? [Validators.required] : []);
    this.liquidacionForm.controls.giroBeneficiario.setValidators(tipo === 'moral' ? [Validators.required] : []);
    this.liquidacionForm.controls.actividadBeneficiario.updateValueAndValidity({ emitEvent: false });
    this.liquidacionForm.controls.giroBeneficiario.updateValueAndValidity({ emitEvent: false });
  }

  private limpiarDatosBeneficiarioLiquidacion(): void {
    this.liquidacionForm.patchValue({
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

  private actualizarEstadoLiquidacionRegistro(): void {
    const requiereDatos = ['otros-bancos', 'otros-bancos-en-red'].includes(this.liquidacionForm.controls.cuentaFueraRed.value);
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
      this.liquidacionForm.patchValue({
        beneficiarioIgualComercio: false,
        tipoCuenta: '',
        cuentaClabe: '',
        nombreBanco: '',
        direccionBanco: '',
        telefonoBanco: '',
        emailBanco: '',
      }, { emitEvent: false });
      this.limpiarDatosBeneficiarioLiquidacion();
      return;
    }

    controles.forEach(control => this.soloConsulta ? control.disable({ emitEvent: false }) : control.enable({ emitEvent: false }));
    this.liquidacionForm.controls.nombreBeneficiario.setValidators([Validators.required]);
    this.liquidacionForm.controls.correoBeneficiario.setValidators([Validators.required, Validators.email]);
    this.liquidacionForm.controls.direccionBeneficiario.setValidators([Validators.required]);
    this.liquidacionForm.controls.rfcBeneficiario.setValidators([Validators.required]);
    this.liquidacionForm.controls.tipoCuenta.setValidators([Validators.required]);
    this.liquidacionForm.controls.cuentaClabe.setValidators([Validators.required]);
    this.liquidacionForm.controls.nombreBanco.setValidators([Validators.required]);
    this.liquidacionForm.controls.direccionBanco.setValidators([Validators.required]);
    this.liquidacionForm.controls.telefonoBanco.setValidators([Validators.required, Validators.pattern(/^\d{10}$/)]);
    this.liquidacionForm.controls.emailBanco.setValidators([Validators.required, Validators.email]);
    this.actualizarValidadoresBeneficiario(this.liquidacionForm.controls.tipoPersonaBeneficiario.value as TipoPersonaBeneficiario);
    controles.forEach(control => control.updateValueAndValidity({ emitEvent: false }));
  }

  private actualizarValidadoresAccesosRegistro(): void {
    const prefijos: PrefijoAccesoRegistro[] = ['admin', 'fac', 'tkt', 'controlador', 'supervisor'];
    const activos = new Set([this.usuarioAccesoActivo]);
    const campos = ['Nombre', 'Paterno', 'Materno', 'Correo', 'ConfirmarCorreo', 'Telefono'] as const;

    prefijos.forEach(prefijo => {
      campos.forEach(campo => {
        const control = this.accesosForm.get(`${prefijo}${campo}`);
        if (!control) return;

        if (!activos.has(prefijo)) {
          control.clearValidators();
          if (campo === 'Correo' || campo === 'ConfirmarCorreo') control.setValidators([Validators.email]);
          control.updateValueAndValidity({ emitEvent: false });
          return;
        }

        if (campo === 'Correo' || campo === 'ConfirmarCorreo') {
          control.setValidators([Validators.required, Validators.email]);
        } else if (campo === 'Telefono') {
          control.setValidators([Validators.required, Validators.pattern(/^\d{10}$/)]);
        } else {
          control.setValidators([Validators.required]);
        }
        control.updateValueAndValidity({ emitEvent: false });
      });
    });

    this.accesosForm.updateValueAndValidity({ emitEvent: false });
  }

  private asegurarUsuarioAccesoActivo(): void {
    const usuarios = this.usuariosAcceso.map(usuario => usuario.prefijo as PrefijoAccesoRegistro);
    if (usuarios.length && !usuarios.includes(this.usuarioAccesoActivo)) {
      this.usuarioAccesoActivo = usuarios[0];
    }
  }

  private sincronizarBeneficiarioDesdeComercio(): void {
    const datos = this.datosForm.getRawValue();
    this.liquidacionForm.patchValue({
      nombreBeneficiario: datos.nombre || datos.razonSocial || datos.nombreComercial,
      apellidoPaternoBeneficiario: datos.apellidoPaterno,
      apellidoMaternoBeneficiario: datos.apellidoMaterno,
      correoBeneficiario: datos.correoComercial || datos.correo,
      direccionBeneficiario: [datos.nombreVialidadComercial, datos.coloniaComercial, datos.municipioComercial].filter(Boolean).join(', '),
      rfcBeneficiario: datos.rfc,
      actividadBeneficiario: datos.actividad,
      giroBeneficiario: datos.giroComercial
    }, { emitEvent: false });
  }

  private camposCoincidenValidator(origen: string, confirmacion: string, errorKey: string): ValidatorFn {
    return (control: AbstractControl): ValidationErrors | null => {
      const a = control.get(origen)?.value;
      const b = control.get(confirmacion)?.value;
      return a && b && a !== b ? { [errorKey]: true } : null;
    };
  }
}
