
import { Router, type Request, type Response } from 'express';
import { readFile } from 'node:fs/promises';

import { ReservationModel } from '../models/Reservation.ts';

import {
    generateReservationCode,
    generateConfirmationToken,
    hashConfirmationToken,
    hashReservationCode,
    compareReservationCode
} from '../services/reservationSecurityService.ts';

import {
    sendReservationRequest,
    sendReservationConfirmed
} from '../services/emailService.ts';

const router = Router();


// Validar el acceso del cliente mediante email, código de reserva y número de mesa
router.post('/login', async (req: Request, res: Response) => {
    try {
        const { email, reservationCode, tableNumber } = req.body;

        // Validar que todos los campos estén rellenos
        if (!email || !reservationCode || !tableNumber) {
            return res.status(400).json({
                message: 'All login fields are required'
            });
        }

        const normalizedEmail = String(email).trim().toLowerCase();
        const normalizedCode = String(reservationCode).trim().toUpperCase();
        const parsedTableNumber = Number(tableNumber);

        // Validar el formato de los datos
        if (
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail) ||
            !/^RDM-[A-F0-9]{16}$/.test(normalizedCode) ||
            !Number.isInteger(parsedTableNumber) ||
            parsedTableNumber < 1 ||
            parsedTableNumber > 10
        ) {
            return res.status(400).json({
                message: 'Invalid login data'
            });
        }

        // Recoger la fecha actual en formato YYYY-MM-DD
        const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Europe/Madrid',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit'
        }).format(new Date());

        // Buscar las reservas confirmadas del cliente para hoy
        const reservations = await ReservationModel.find({
            email: normalizedEmail,
            date: today,
            status: 'confirmed',
            reservationCodeHash: { $exists: true }
        });

        // Comprobar el código introducido con cada hash
        let reservation = null;

        for (const candidate of reservations) {
            if (
                candidate.reservationCodeHash &&
                await compareReservationCode(
                    normalizedCode,
                    candidate.reservationCodeHash
                )
            ) {
                reservation = candidate;
                break;
            }
        }

        if (!reservation) {
            return res.status(401).json({
                message: 'No confirmed reservation found for today with these details'
            });
        }

        // Conservar un borrador anónimo al regenerar la sesión tras el login.
        const reservationDraft = req.session.reservationDraft;

        await new Promise<void>((resolve, reject) => {
            req.session.regenerate(error => error ? reject(error) : resolve());
        });

        if (reservationDraft) {
            req.session.reservationDraft = reservationDraft;
        }
        req.session.reservationId = reservation._id.toString();
        req.session.customerName = reservation.name;
        req.session.email = reservation.email;
        req.session.tableNumber = parsedTableNumber;

        return res.status(200).json({
            message: 'Login successful',
            customer: {
                name: reservation.name,
                email: reservation.email,
                tableNumber: parsedTableNumber
            }
        });

    } catch (error) {
        console.error('Error validating customer access:', error);

        return res.status(500).json({
            message: 'Could not validate customer access'
        });
    }
});

// Cerrar la sesión del cliente
router.post('/logout', async (req: Request, res: Response) => {
    req.session.destroy(error => {
        if (error) {
            console.error('Error closing customer session:', error);
            return res.status(500).json({ message: 'Could not close the session' });
        }

        res.clearCookie('restaurant.sid');
        return res.status(200).json({ message: 'Logout successful' });
    });
});


// Recuperar el borrador de reserva de esta sesión
router.get('/draft', (req: Request, res: Response) => {
    return res.status(200).json({
        draft: req.session.reservationDraft ?? null
    });
});


// Guardar o actualizar parcialmente el borrador de reserva
router.put('/draft', (req: Request, res: Response) => {
    const body: unknown = req.body;

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return res.status(400).json({ message: 'Invalid reservation draft' });
    }

    const input = body as Record<string, unknown>;
    const draft: NonNullable<Request['session']['reservationDraft']> = {
        ...(req.session.reservationDraft ?? {}),
        updatedAt: new Date().toISOString()
    };
    const stringFields = ['date', 'hour', 'name', 'email', 'phone'] as const;
    const maxLengths = { date: 10, hour: 5, name: 100, email: 254, phone: 30 };

    for (const field of stringFields) {
        if (!(field in input)) continue;
        const value = input[field];

        if (typeof value !== 'string' || value.length > maxLengths[field]) {
            return res.status(400).json({ message: `Invalid ${field} in reservation draft` });
        }

        draft[field] = value.trim();
    }

    if ('persons' in input) {
        const value = input.persons;

        if (value === null || value === '') {
            delete draft.persons;
        } else {
            if (typeof value !== 'number' && typeof value !== 'string') {
                return res.status(400).json({ message: 'Invalid persons in reservation draft' });
            }

            const persons = Number(value);
            if (!Number.isInteger(persons) || persons < 1 || persons > 6) {
                return res.status(400).json({ message: 'Invalid persons in reservation draft' });
            }
            draft.persons = persons;
        }
    }

    draft.updatedAt = new Date().toISOString();
    req.session.reservationDraft = draft;

    return req.session.save(error => {
        if (error) {
            console.error('Error saving reservation draft:', error);
            return res.status(500).json({ message: 'Could not save reservation draft' });
        }

        return res.status(200).json({ message: 'Reservation draft saved' });
    });
});


// Borrar el borrador sin cerrar la sesión de login
router.delete('/draft', (req: Request, res: Response) => {
    delete req.session.reservationDraft;

    return req.session.save(error => {
        if (error) {
            console.error('Error deleting reservation draft:', error);
            return res.status(500).json({ message: 'Could not delete reservation draft' });
        }

        return res.status(200).json({ message: 'Reservation draft deleted' });
    });
});


// Crear una nueva reserva
router.post('/', async (req: Request, res: Response) => {
    try {
        const { date, hour, persons, name, email, phone } = req.body;

        // Validar los campos de la reserva
        if (!date || !hour || !persons || !name || !email || !phone) {
            return res.status(400).json({
                message: 'All reservation fields are required'
            });
        }

        const numberOfPersons = Number(persons);
        const normalizedEmail = String(email).trim().toLowerCase();

        if (
            !Number.isInteger(numberOfPersons) ||
            numberOfPersons < 1 ||
            numberOfPersons > 6 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
        ) {
            return res.status(400).json({
                message: 'Invalid reservation data'
            });
        }

        // Generar el token de confirmación
        const confirmationToken = generateConfirmationToken();
        const confirmationTokenHash = hashConfirmationToken(confirmationToken);

        // Guardar la reserva con estado pendiente
        const reservation = await ReservationModel.create({
            date,
            hour,
            persons: numberOfPersons,
            name: String(name).trim(),
            email: normalizedEmail,
            phone: String(phone).trim(),
            confirmationTokenHash,
            status: 'pending',
            confirmedAt: null
        });

        const backendUrl = process.env.BACKEND_URL;

        if (!backendUrl) {
            await reservation.deleteOne();
            throw new Error('BACKEND_URL is not configured');
        }

        // Construir el enlace de confirmación
        const confirmationUrl = new URL(
            '/api/reservations/confirm',
            backendUrl
        );

        confirmationUrl.searchParams.set('token', confirmationToken);

        // Enviar el primer correo con el enlace de confirmación
        try {
            await sendReservationRequest(
                {
                    email: normalizedEmail,
                    nombre: String(name).trim(),
                    fecha: date,
                    hora: hour,
                    personas: numberOfPersons,
                    telefono: String(phone).trim()
                },
                confirmationUrl.toString()
            );
        } catch (error) {
            await reservation.deleteOne();
            throw error;
        }

        delete req.session.reservationDraft;

        return res.status(201).json({
            message: 'Reservation request received. Check your email to confirm it.'
        });

    } catch (error) {
        console.error('Error creating reservation:', error);

        return res.status(500).json({
            message: 'Could not create the reservation'
        });
    }
});


// Confirmar la reserva mediante el enlace del correo
router.get('/confirm', async (req: Request, res: Response) => {
    try {
        const token = req.query.token;

        if (typeof token !== 'string' || !token) {
            return res.status(400).send(
                'Invalid confirmation link.'
            );
        }

        // Buscar el token de confirmación
        const tokenHash = hashConfirmationToken(token);

        const reservation = await ReservationModel.findOne({
            confirmationTokenHash: tokenHash,
            status: 'pending'
        });

        if (!reservation) {
            return res.status(400).send(
                'This link is invalid or the reservation has already been confirmed.'
            );
        }

        // Generar el código de reserva
        const reservationCode = generateReservationCode();

        // Generar el hash del código con bcrypt
        reservation.reservationCodeHash = await hashReservationCode(reservationCode);

        // Confirmar la reserva
        reservation.status = 'confirmed';
        reservation.confirmedAt = new Date();

        await reservation.save();

        // Enviar el segundo correo con el código original
        await sendReservationConfirmed(
            {
                email: reservation.email,
                nombre: reservation.name,
                fecha: reservation.date,
                hora: reservation.hour,
                personas: reservation.persons,
                telefono: reservation.phone
            },
            reservationCode
        );

        // Mostrar la página de reserva confirmada
        const html = await readFile(
            new URL('../views/reservationConfirmed.html', import.meta.url),
            'utf8'
        );

        return res.status(200).type('html').send(html);

    } catch (error) {
        console.error('Error confirming reservation:', error);

        return res.status(500).send(
            'An error occurred while confirming the reservation.'
        );
    }
});

export default router;
