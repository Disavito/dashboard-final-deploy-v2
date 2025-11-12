CREATE OR REPLACE FUNCTION public.get_active_socios()
RETURNS SETOF public.socio_titulares
LANGUAGE plpgsql
AS $$
BEGIN
  RETURN QUERY
  SELECT st.*
  FROM public.socio_titulares st
  WHERE
    -- Condición 1: El socio tiene al menos un ingreso o venta válido
    EXISTS (
      SELECT 1
      FROM public.ingresos i
      WHERE i.dni = st.dni
        AND i.transaction_type NOT IN ('Nota de Crédito') -- Asume que 'Nota de Crédito' es el tipo para devoluciones/anulaciones
    )
    OR
    -- Condición 2: El socio no tiene ningún registro en la tabla de ingresos (pago pendiente/no registrado)
    NOT EXISTS (
      SELECT 1
      FROM public.ingresos i
      WHERE i.dni = st.dni
    );
END;
$$;
