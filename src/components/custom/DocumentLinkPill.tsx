import React from 'react';
import { Badge } from '@/components/ui/badge';
import { FileText, Map, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface DocumentLinkPillProps {
  type: string;
  link: string;
  isDeletable?: boolean;
  documentId?: number;
  onDelete?: (id: number, type: string) => void;
}

const DocumentLinkPill: React.FC<DocumentLinkPillProps> = ({
  type,
  link,
  isDeletable = false,
  documentId,
  onDelete,
}) => {
  const getIcon = (docType: string) => {
    switch (docType) {
      case 'Planos de ubicación':
        return <Map className="h-3 w-3 mr-1" />;
      case 'Memoria descriptiva':
        return <FileText className="h-3 w-3 mr-1" />;
      case 'Comprobante de Pago':
        return <FileText className="h-3 w-3 mr-1" />;
      case 'Ficha':
        return <FileText className="h-3 w-3 mr-1" />;
      case 'Contrato':
        return <FileText className="h-3 w-3 mr-1" />;
      default:
        return <FileText className="h-3 w-3 mr-1" />;
    }
  };

  const handleInternalDelete = (e: React.MouseEvent) => {
    e.stopPropagation(); // Prevent opening the link
    if (documentId && onDelete) {
      onDelete(documentId, type);
    }
  };

  return (
    <Badge
      variant="outline"
      className="flex items-center gap-1 pr-1 text-xs font-normal bg-surface border-border text-text hover:bg-muted/50 transition-colors duration-200"
    >
      {getIcon(type)}
      <a
        href={link}
        target="_blank"
        rel="noopener noreferrer"
        className="hover:underline focus:outline-none focus:ring-1 focus:ring-primary rounded-sm"
      >
        {type}
      </a>
      {isDeletable && (
        <Button
          variant="ghost"
          size="icon"
          className="h-5 w-5 p-0.5 ml-1 text-destructive hover:bg-destructive/20 rounded-full"
          onClick={handleInternalDelete}
          aria-label={`Eliminar ${type}`}
        >
          <Trash2 className="h-3 w-3" />
        </Button>
      )}
    </Badge>
  );
};

export default DocumentLinkPill;
