package co.com.gtc.prospeccion.sending.dto;

/**
 * Qué hizo una pasada del despachador (tarea 5.2).
 *
 * @param sent      enviados
 * @param retried   fallaron con un error temporal y vuelven a intentarse más tarde
 * @param failed    fallaron del todo (error permanente o sin más intentos)
 * @param cancelled no se enviaron porque el destinatario se dio de baja o el borrador dejó de estar aprobado
 * @param stoppedBy por qué paró: sin turnos, límite diario, espaciado, tope por pasada o datos que faltan
 * @param lastError el motivo del último correo que no salió (sin correos de personas), o null; se muestra en la
 *                  pantalla para no tener que buscarlo en el log
 */
public record DispatchResultDTO(int sent, int retried, int failed, int cancelled, String stoppedBy, String lastError) {

    public DispatchResultDTO(int sent, int retried, int failed, int cancelled, String stoppedBy) {
        this(sent, retried, failed, cancelled, stoppedBy, null);
    }

    public static DispatchResultDTO stopped(String reason) {
        return new DispatchResultDTO(0, 0, 0, 0, reason, null);
    }
}
