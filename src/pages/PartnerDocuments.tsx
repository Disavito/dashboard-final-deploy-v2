import { useState, useEffect, useMemo, useCallback } from 'react';
import { supabase } from '@/lib/supabaseClient';
import { toast } from 'sonner';
import { ColumnDef } from '@tanstack/react-table';
import { DataTable } from '@/components/ui-custom/DataTable';
import { Loader2, FolderSearch, Search, Upload, FileWarning } from 'lucide-react'; // Eliminado Trash2
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { UploadDocumentModal } from '@/components/custom/UploadDocumentModal';
import DocumentLinkPill from '@/components/custom/DocumentLinkPill';
import ConfirmationDialog from '@/components/ui-custom/ConfirmationDialog';
import { useUser } from '@/context/UserContext'; // Import useUser

// Define la estructura de un documento de socio
interface SocioDocumento {
  id: number;
  tipo_documento: string;
  link_documento: string | null;
}

// Define la información de pago obtenida de la tabla 'ingresos'
interface IngresoInfo {
  status: 'Pagado' | 'No Pagado';
  receipt_number: string | null;
}

// Estructura principal para un socio con sus documentos e información de pago
interface SocioConDocumentos {
  id: number;
  dni: string;
  nombres: string;
  apellidoPaterno: string;
  apellidoMaterno: string;
  localidad: string;
  mz: string | null; // Nueva propiedad
  lote: string | null; // Nueva propiedad
  socio_documentos: SocioDocumento[];
  paymentInfo: IngresoInfo;
}

type DocumentoRequerido = 'Planos de ubicación' | 'Memoria descriptiva';

function PartnerDocuments() {
  const { roles } = useUser(); // Get user roles
  const isAdmin = useMemo(() => roles?.includes('admin'), [roles]); // Check if user is Admin (lowercase 'admin')

  const [sociosConDocumentos, setSociosConDocumentos] = useState<SocioConDocumentos[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedLocalidad, setSelectedLocalidad] = useState('all');
  const [localidades, setLocalidades] = useState<string[]>([]);
  const [modalState, setModalState] = useState<{
    isOpen: boolean;
    socioId: number | null;
    socioName: string;
    documentType: DocumentoRequerido | null;
  }>({
    isOpen: false,
    socioId: null,
    socioName: '',
    documentType: null,
  });

  // Nuevo estado para el diálogo de confirmación de eliminación
  const [deleteModalState, setDeleteModalState] = useState<{
    isOpen: boolean;
    documentId: number | null;
    documentName: string;
  }>({
    isOpen: false,
    documentId: null,
    documentName: '',
  });
  const [isDeleting, setIsDeleting] = useState(false); // Estado de carga para la eliminación

  // AHORA INCLUIMOS 'Comprobante de Pago'
  const allowedDocumentTypes = useMemo(() => [
    "Planos de ubicación",
    "Memoria descriptiva",
    "Ficha",
    "Contrato",
    "Comprobante de Pago"
  ], []);

  const requiredDocumentTypes: DocumentoRequerido[] = useMemo(() => [
    "Planos de ubicación",
    "Memoria descriptiva"
  ], []);

  const fetchAllData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Obtener socios (con sus documentos anidados), localidades e ingresos
      const [sociosRes, localidadesRes, ingresosRes] = await Promise.all([
        supabase
          .from('socio_titulares')
          .select(`
            id, dni, nombres, apellidoPaterno, apellidoMaterno, localidad, mz, lote,
            socio_documentos (id, tipo_documento, link_documento)
          `)
          .order('apellidoPaterno', { ascending: true }),
        supabase.from('socio_titulares').select('localidad').neq('localidad', null),
        // MODIFICACIÓN: Incluir transaction_type en la consulta de ingresos
        supabase.from('ingresos').select('dni, receipt_number, transaction_type').neq('dni', null)
      ]);

      if (sociosRes.error) throw sociosRes.error;
      if (localidadesRes.error) throw localidadesRes.error;
      if (ingresosRes.error) throw ingresosRes.error;

      console.log("[DEBUG] Raw Ingresos Data:", ingresosRes.data); // Log raw ingresos data

      const uniqueLocalidades = [...new Set(localidadesRes.data.map(item => item.localidad).filter(Boolean) as string[])];
      setLocalidades(uniqueLocalidades.sort());

      // NUEVO: Map para almacenar TODOS los registros de ingresos por DNI
      const ingresosByDniMap = new Map<string, Array<{ receipt_number: string | null; transaction_type: string | null }>>();
      ingresosRes.data.forEach(ingreso => {
        if (ingreso.dni) {
          const currentRecords = ingresosByDniMap.get(ingreso.dni) || [];
          ingresosByDniMap.set(ingreso.dni, [...currentRecords, { receipt_number: ingreso.receipt_number, transaction_type: ingreso.transaction_type }]);
        }
      });

      // NUEVO: Map para filtrar documentos de comprobante de pago por tipo de transacción
      const receiptTransactionTypeMap = new Map<string, string>();
      ingresosRes.data.forEach(ingreso => {
        if (ingreso.receipt_number && ingreso.transaction_type) {
          // CRÍTICO: Asegurar que el receipt_number esté limpio de espacios en blanco
          receiptTransactionTypeMap.set(ingreso.receipt_number.trim(), ingreso.transaction_type);
        }
      });
      console.log("receiptTransactionTypeMap content:", Array.from(receiptTransactionTypeMap.entries()));


      // 2. Procesar y combinar la información
      const processedData = sociosRes.data.map(socio => {
        const allPaymentRecordsForSocio = ingresosByDniMap.get(socio.dni) || [];

        // Determinar el estado de pago: 'Pagado' si existe CUALQUIER registro de ingreso
        const hasPayment = allPaymentRecordsForSocio.length > 0;

        // Encontrar un número de recibo preferido: priorizar 'Ingreso' o 'Venta'
        let preferredReceiptNumber: string | null = null;
        for (const record of allPaymentRecordsForSocio) {
          // FIX: Asegurar que transaction_type no sea null antes de usar .includes()
          if (record.receipt_number && record.transaction_type && ['Ingreso', 'Venta'].includes(record.transaction_type)) {
            preferredReceiptNumber = record.receipt_number;
            break; // Se encontró uno preferido, detener la búsqueda
          }
        }

        const paymentInfo: IngresoInfo = {
          status: hasPayment ? 'Pagado' : 'No Pagado',
          receipt_number: preferredReceiptNumber, // Usar el número de recibo preferido
        };

        return {
          ...socio,
          socio_documentos: socio.socio_documentos.filter(doc => {
            console.log(`[DEBUG FILTER] Processing document: ID=${doc.id}, Type='${doc.tipo_documento}', Link='${doc.link_documento}'`);

            const isAllowedType = allowedDocumentTypes.includes(doc.tipo_documento) && doc.link_documento;

            if (!isAllowedType) {
              console.log(`[DEBUG FILTER] Document ID=${doc.id} excluded: Not allowed type or no link.`);
              return false; // Excluir si no es un tipo permitido o no tiene link
            }

            // Lógica específica para "Comprobante de Pago":
            // Solo mostrar si el tipo de transacción es 'Ingreso' o 'Venta'
            if (doc.tipo_documento === 'Comprobante de Pago' && doc.link_documento) {
              const fileName = doc.link_documento.split('/').pop(); // Ej: "B001-123.pdf"
              // CRÍTICO: Asegurar que el receiptNumber extraído esté limpio de espacios en blanco
              const receiptNumber = fileName ? fileName.split('.').slice(0, -1).join('.').trim() : null; // Ej: "B001-123"

              console.log(`--- Processing Comprobante de Pago ---`);
              console.log(`Doc Link: ${doc.link_documento}`);
              console.log(`Extracted FileName: ${fileName}`);
              console.log(`Extracted ReceiptNumber: '${receiptNumber}'`); // Usar comillas para ver espacios

              if (receiptNumber) {
                const transactionType = receiptTransactionTypeMap.get(receiptNumber);
                // FIX: Asegurar que transactionType no sea undefined antes de usar .includes()
                const shouldInclude = transactionType && ['Ingreso', 'Venta'].includes(transactionType);
                console.log(`[DEBUG] Transaction Type from Map for '${receiptNumber}': '${transactionType}'`); // Log transaction type
                console.log(`[DEBUG] Should Include (Ingreso/Venta): ${shouldInclude}`); // Log boolean result
                return shouldInclude;
              }
              console.log(`ReceiptNumber could not be extracted or was null. Hiding.`);
              return false;
            }
            console.log(`[DEBUG FILTER] Document ID=${doc.id} included: Not 'Comprobante de Pago' but allowed.`);
            return true; // Para todos los demás tipos de documentos permitidos
          }),
          paymentInfo,
        };
      });

      setSociosConDocumentos(processedData as any);
      setError(null);
    } catch (error: any) {
      console.error('Error fetching data:', error.message);
      setError('Error al cargar los datos. Por favor, revisa la consola para más detalles.');
      toast.error('Error al cargar datos', { description: error.message });
      setSociosConDocumentos([]);
    } finally {
      setLoading(false);
    }
  }, [allowedDocumentTypes]);


  useEffect(() => {
    fetchAllData();
  }, [fetchAllData]);

  const handleOpenModal = (socio: SocioConDocumentos, documentType: DocumentoRequerido) => {
    const fullName = `${socio.nombres || ''} ${socio.apellidoPaterno || ''}`.trim();
    setModalState({
      isOpen: true,
      socioId: socio.id,
      socioName: fullName,
      documentType: documentType,
    });
  };

  // Función para abrir el diálogo de confirmación de eliminación
  const handleDeleteClick = (docId: number, docType: string) => {
    setDeleteModalState({
      isOpen: true,
      documentId: docId,
      documentName: docType,
    });
  };

  // Función para confirmar y ejecutar la eliminación del documento
  const confirmDeleteDocument = useCallback(async () => {
    if (!deleteModalState.documentId) return;

    setIsDeleting(true); // Activar estado de carga para la eliminación
    try {
      // Primero, obtener el link del documento para eliminar el archivo del almacenamiento
      const { data: docData, error: fetchError } = await supabase
        .from('socio_documentos')
        .select('link_documento')
        .eq('id', deleteModalState.documentId)
        .single();

      if (fetchError) throw fetchError;

      const documentLink = docData?.link_documento;

      // Eliminar el registro de la base de datos
      const { error: deleteError } = await supabase
        .from('socio_documentos')
        .delete()
        .eq('id', deleteModalState.documentId);

      if (deleteError) throw deleteError;

      // Si existe documentLink, intentar eliminar el archivo del almacenamiento
      let storageDeletionSuccess = true;
      if (documentLink) {
        const urlParts = documentLink.split('/public/');
        if (urlParts.length > 1) {
          const storagePath = urlParts[1];
          const pathSegments = storagePath.split('/');
          const bucketName = pathSegments[0];
          const filePathInBucket = pathSegments.slice(1).join('/');

          const { error: storageError } = await supabase.storage
            .from(bucketName)
            .remove([filePathInBucket]);

          if (storageError) {
            storageDeletionSuccess = false;
            console.warn(`Failed to delete file from storage: ${filePathInBucket}`, storageError.message);
            toast.warning('Documento eliminado de la base de datos, pero hubo un error al eliminar el archivo del almacenamiento.', {
              description: storageError.message,
            });
          }
        }
      }

      if (storageDeletionSuccess) {
        toast.success('Documento eliminado correctamente.');
      } else {
        toast.success('Documento eliminado de la base de datos.'); // Más específico si el almacenamiento falló
      }

      setDeleteModalState({ isOpen: false, documentId: null, documentName: '' });
      fetchAllData(); // Refrescar los datos de la tabla
    } catch (error: any) {
      console.error('Error deleting document:', error.message);
      toast.error('Error al eliminar el documento', { description: error.message });
    } finally {
      setIsDeleting(false); // Desactivar estado de carga
    }
  }, [deleteModalState.documentId, fetchAllData]);


  const filteredData = useMemo(() => {
    return sociosConDocumentos.filter(socio => {
      const searchLower = searchQuery.toLowerCase().trim();
      const fullName = (`${socio.nombres || ''} ${socio.apellidoPaterno || ''} ${socio.apellidoMaterno || ''}`).toLowerCase().trim();
      const dni = (socio.dni || '').toLowerCase();
      const mz = (socio.mz || '').toLowerCase();
      const lote = (socio.lote || '').toLowerCase();
      const matchesLocalidad = selectedLocalidad === 'all' || socio.localidad === selectedLocalidad;
      if (!searchLower) return matchesLocalidad;
      const searchTerms = searchLower.split(' ').filter(term => term.length > 0);
      const matchesDni = dni.includes(searchLower);
      const matchesName = searchTerms.every(term => fullName.includes(term));
      const matchesMz = mz.includes(searchLower);
      const matchesLote = lote.includes(searchLower);
      return matchesLocalidad && (matchesDni || matchesName || matchesMz || matchesLote);
    });
  }, [sociosConDocumentos, searchQuery, selectedLocalidad]);

  const columns: ColumnDef<SocioConDocumentos>[] = useMemo(
    () => [
      {
        accessorKey: 'nombreCompleto',
        header: 'Nombre Completo',
        cell: ({ row }) => {
          const socio = row.original;
          const fullName = `${socio.nombres || ''} ${socio.apellidoPaterno || ''} ${socio.apellidoMaterno || ''}`.trim();
          return <div className="font-medium text-text">{fullName || 'N/A'}</div>;
        },
      },
      {
        accessorKey: 'dni',
        header: 'DNI',
        cell: ({ row }) => <div className="text-textSecondary">{row.getValue('dni') || 'N/A'}</div>,
      },
      {
        accessorKey: 'mz',
        header: 'Mz',
        cell: ({ row }) => <div className="text-textSecondary">{row.getValue('mz') || 'N/A'}</div>,
      },
      {
        accessorKey: 'lote',
        header: 'Lote',
        cell: ({ row }) => <div className="text-textSecondary">{row.getValue('lote') || 'N/A'}</div>,
      },
      {
        accessorKey: 'paymentInfo.status',
        header: 'Estado de Pago',
        cell: ({ row }) => {
          const { status } = row.original.paymentInfo;
          return (
            <Badge variant={status === 'Pagado' ? 'success' : 'destructive'}>
              {status}
            </Badge>
          );
        },
      },
      {
        accessorKey: 'paymentInfo.receipt_number',
        header: 'N° Recibo',
        cell: ({ row }) => row.original.paymentInfo.receipt_number || <span className="text-textSecondary/70 italic">N/A</span>,
      },
      {
        id: 'documentos',
        header: 'Documentos',
        cell: ({ row }) => {
          // LÓGICA SIMPLIFICADA: Solo usamos socio_documentos
          const { socio_documentos } = row.original;

          if (socio_documentos.length === 0) {
            return <span className="text-textSecondary/70 italic text-sm">Sin documentos</span>;
          }
          
          return (
            <div className="flex flex-wrap gap-2 items-start">
              {socio_documentos.map((doc) => (
                <DocumentLinkPill
                  key={doc.id}
                  type={doc.tipo_documento}
                  link={doc.link_documento!}
                  isDeletable={isAdmin && ['Planos de ubicación', 'Memoria descriptiva'].includes(doc.tipo_documento)} // Restricted to Admin
                  documentId={doc.id}
                  onDelete={handleDeleteClick}
                />
              ))}
            </div>
          );
        },
      },
      {
        id: 'acciones',
        header: 'Subir Faltantes',
        cell: ({ row }) => {
          const socio = row.original;
          const missingDocs = requiredDocumentTypes.filter(docType => {
            const doc = socio.socio_documentos.find(d => d.tipo_documento === docType);
            return !doc || !doc.link_documento;
          });

          if (missingDocs.length === 0) {
            return <span className="text-sm text-success italic">Completo</span>;
          }

          return (
            <div className="flex flex-col items-start gap-2">
              {missingDocs.map(docType => (
                <Button
                  key={docType}
                  variant="outline"
                  size="sm"
                  className="text-xs h-auto py-1 px-2"
                  onClick={() => handleOpenModal(socio, docType)}
                >
                  <Upload className="mr-2 h-3 w-3" />
                  Subir {docType === 'Planos de ubicación' ? 'Planos' : 'Memoria'}
                </Button>
              ))}
            </div>
          );
        },
      },
    ],
    [requiredDocumentTypes, handleDeleteClick, isAdmin] // Add isAdmin to dependencies
  );

  const renderContent = () => {
    if (loading) {
      return (
        <div className="flex items-center justify-center h-64">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          <p className="ml-3 text-lg">Cargando socios...</p>
        </div>
      );
    }

    if (filteredData.length === 0) {
      return (
        <div className="text-center py-16 px-6 bg-surface/50 rounded-lg border-2 border-dashed border-border">
          <FileWarning className="mx-auto h-12 w-12 text-textSecondary" />
          <h3 className="mt-4 text-xl font-semibold text-text">No se encontraron socios</h3>
          <p className="mt-2 text-sm text-textSecondary">
            Prueba a cambiar los filtros de búsqueda o de localidad.
          </p>
          <p className="mt-1 text-xs text-textSecondary/70">
            (Si esperabas ver datos, verifica que tu rol tenga permisos para acceder a los titulares).
          </p>
        </div>
      );
    }

    return <DataTable columns={columns} data={filteredData} />;
  };

  if (error) {
    return (
      <div className="min-h-screen bg-background text-text font-sans flex items-center justify-center">
        <p className="text-destructive text-lg text-center p-4">{error}</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-text font-sans p-6">
      <header className="relative h-48 md:h-64 flex items-center justify-center overflow-hidden bg-gradient-to-br from-accent to-primary rounded-xl shadow-lg mb-8">
        <img
          src="https://images.pexels.com/photos/1181352/pexels-photo-1181352.jpeg?auto=compress&cs=tinysrgb&w=1260&h=750&dpr=2"
          alt="Document organization"
          className="absolute inset-0 w-full h-full object-cover opacity-20"
        />
        <div className="relative z-10 text-center p-4">
          <h1 className="text-4xl md:text-5xl font-extrabold text-white drop-shadow-lg leading-tight">
            Documentos de Socios
          </h1>
          <p className="mt-2 text-lg md:text-xl text-white text-opacity-90 max-w-2xl mx-auto">
            Filtra, busca y accede a la documentación clave de cada socio.
          </p>
        </div>
      </header>

      <div className="container mx-auto py-10">
        <Card className="bg-surface rounded-xl shadow-lg border-border">
          <CardHeader className="border-b border-border/50">
            <CardTitle className="text-2xl font-bold text-primary flex items-center gap-3">
              <FolderSearch className="h-7 w-7" />
              Socio y Documentos
            </CardTitle>
            <CardDescription className="text-textSecondary pt-1">
              Tabla de socios con enlaces directos a sus documentos, estado de pago y filtros de búsqueda.
            </CardDescription>
          </CardHeader>
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-center gap-4 mb-6">
              <div className="relative w-full md:flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-5 w-5 text-textSecondary" />
                <Input
                  placeholder="Buscar por DNI, nombre, apellidos, mz o lote..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10 w-full bg-background border-border rounded-lg focus:ring-2 focus:ring-primary"
                />
              </div>
              <Select value={selectedLocalidad} onValueChange={setSelectedLocalidad}>
                <SelectTrigger className="w-full md:w-[220px] bg-background border-border rounded-lg focus:ring-2 focus:ring-primary">
                  <SelectValue placeholder="Filtrar por localidad" />
                </SelectTrigger>
                <SelectContent className="border-border bg-surface">
                  <SelectItem value="all">Todas las localidades</SelectItem>
                  {localidades.map(loc => (
                    <SelectItem key={loc} value={loc}>{loc}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {renderContent()}
          </CardContent>
        </Card>
      </div>
      <UploadDocumentModal
        isOpen={modalState.isOpen}
        onOpenChange={(isOpen) => {
          if (!isOpen) {
            setModalState({ isOpen: false, socioId: null, socioName: '', documentType: null });
          }
        }}
        socioId={modalState.socioId}
        socioName={modalState.socioName}
        documentType={modalState.documentType}
        onUploadSuccess={() => {
          toast.info('Actualizando la tabla de documentos...');
          fetchAllData(); // Re-fetch data to show the new document
        }}
      />

      {/* Diálogo de confirmación para eliminar documentos */}
      <ConfirmationDialog
        isOpen={deleteModalState.isOpen}
        onClose={() => setDeleteModalState({ isOpen: false, documentId: null, documentName: '' })}
        onConfirm={confirmDeleteDocument}
        title="Confirmar Eliminación de Documento"
        description={`¿Estás seguro de que deseas eliminar el documento "${deleteModalState.documentName}"? Esta acción es irreversible y también intentará eliminar el archivo del almacenamiento.`}
        data={{
          'Tipo de Documento': deleteModalState.documentName,
          'ID del Documento': deleteModalState.documentId,
        }}
        confirmButtonText="Eliminar Documento"
        isConfirming={isDeleting}
      />
    </div>
  );
}

export default PartnerDocuments;
