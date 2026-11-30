import { Router } from 'express';
import { Drink } from '../models/Drinks.ts';
import { FALLBACK_DRINKS } from '../data/fallbackDrinks.ts';
import { getAllDetailedDrinks } from '../services/cocktailApi.ts';

const router = Router();
let startupSyncPromise: Promise<void> | undefined;

async function synchronizeDrinksAtStartup(): Promise<void> {
    let externalDrinks;

    // Fetch the entire API catalogue before writing to MongoDB. If any request
    // fails, existing database documents are left untouched.
    try {
        externalDrinks = await getAllDetailedDrinks();
    } catch (error) {
        console.error('Could not synchronize drinks from TheCocktailDB:', error);

        const existingCount = await Drink.countDocuments();
        if (existingCount === 0) {
            await Drink.insertMany(FALLBACK_DRINKS);
            console.log('Fallback drinks saved in MongoDB');
        } else {
            console.log('Keeping existing drinks in MongoDB; API sync failed');
        }

        return;
    }

    const savedDrinks = await Drink.find();
    const savedDrinksMap = new Map(
        savedDrinks.map((drink) => [drink.idDrink, drink])
    );
    const operations = [];

    for (const externalDrink of externalDrinks) {
        const savedDrink = savedDrinksMap.get(externalDrink.idDrink);

        if (!savedDrink) {
            operations.push({
                insertOne: {
                    document: {
                        ...externalDrink,
                        local: false
                    }
                }
            });
            continue;
        }

        const savedIngredients = savedDrink.ingredients.map((ingredient) => ({
            name: ingredient.name,
            image: ingredient.image
        }));

        const changed =
            savedDrink.strDrink !== externalDrink.strDrink ||
            savedDrink.strAlcoholic !== externalDrink.strAlcoholic ||
            savedDrink.strDrinkThumb !== externalDrink.strDrinkThumb ||
            savedDrink.price !== externalDrink.price ||
            JSON.stringify(savedIngredients) !== JSON.stringify(externalDrink.ingredients);

        if (changed) {
            operations.push({
                updateOne: {
                    filter: { idDrink: externalDrink.idDrink },
                    update: {
                        $set: {
                            strDrink: externalDrink.strDrink,
                            strAlcoholic: externalDrink.strAlcoholic,
                            strDrinkThumb: externalDrink.strDrinkThumb,
                            price: externalDrink.price,
                            ingredients: externalDrink.ingredients
                        }
                    }
                }
            });
        }
    }

    if (operations.length > 0) {
        await Drink.bulkWrite(operations);
        console.log(`Drink sync complete: ${operations.length} drinks added or updated`);
    } else {
        console.log('Drink sync complete: no changes detected');
    }
}

// Start one catalogue sync after MongoDB connects; requests can wait for it.
export function syncDrinksAtStartup(): Promise<void> {
    if (!startupSyncPromise) {
        startupSyncPromise = synchronizeDrinksAtStartup().catch((error: unknown) => {
            console.error('Could not save the drink catalogue:', error);
        });
    }

    return startupSyncPromise;
}

router.get('/', async (_req, res) => {
    try {
        if (startupSyncPromise) {
            await startupSyncPromise;
        }

        const drinks = await Drink.find();
        return res.json(drinks);
    } catch (error) {
        console.error('Error getting drinks:', error);
        return res.status(500).json({ message: 'Error getting drinks' });
    }
});

router.get('/:id', async (req, res) => {
    try {
        if (startupSyncPromise) {
            await startupSyncPromise;
        }

        const drink = await Drink.findOne({ idDrink: req.params.id });

        if (!drink) {
            return res.status(404).json({ message: 'Drink not found' });
        }

        return res.status(200).json(drink);
    } catch (error) {
        console.error('Error getting drink:', error);
        return res.status(500).json({ message: 'Internal server error' });
    }
});

export default router;
