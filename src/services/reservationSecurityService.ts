
import { randomBytes, createHash } from 'node:crypto';
import { hash, compare } from 'bcrypt';


// codigo de reserva único para cada reserva
export function generateReservationCode(): string {
    return `RDM-${randomBytes(8).toString('hex').toUpperCase()}`;
}

// Generar el hash del código de reserva
export async function hashReservationCode(code: string): Promise<string> {
    return hash(code, 10);
}

// Comparar el código introducido con el hash guardado
export async function compareReservationCode(
    code: string,
    codeHash: string
): Promise<boolean> {
    return compare(code, codeHash);
}


// Token seguro para confirmar la reserva, se envía al correo del cliente
export function generateConfirmationToken(): string {
    return randomBytes(32).toString('hex');
}

//hasea el token de confirmación para guardarlo en la base de datos
export function hashConfirmationToken(token: string): string {
    return createHash('sha256')
        .update(token)
        .digest('hex');
}
