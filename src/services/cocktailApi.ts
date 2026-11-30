
interface CocktailDbDrink {
    idDrink: string;
    strDrink: string;
    strDrinkThumb: string;
}

interface CocktailDbResponse {
    drinks: CocktailDbDrink[] | null;
}

interface CocktailDbFullDrink extends CocktailDbDrink {
    strAlcoholic: string;
    [key: string]: string | null;
}

interface CocktailDbFullResponse {
    drinks: CocktailDbFullDrink[] | null;
}

export interface DrinkIngredient {
    name: string;
    image: string;
}

export interface ExternalDrink {
    idDrink: string;
    strDrink: string;
    strAlcoholic: string;
    strDrinkThumb: string;
    price: number;
}

export interface DetailedExternalDrink extends ExternalDrink {
    ingredients: DrinkIngredient[];
}

function getPrice(idDrink: string): number {
    const id = Number(idDrink);
    return 5 + (id % 6) * 0.5;
}

function wait(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchCocktailDb(url: string): Promise<Response> {
    for (let attempt = 0; attempt < 4; attempt += 1) {
        const response = await fetch(url);

        if (response.status !== 429 || attempt === 3) {
            return response;
        }

        const retryAfterHeader = response.headers.get('retry-after');
        const retryAfterSeconds = retryAfterHeader ? Number(retryAfterHeader) : NaN;
        const delayMs = Number.isFinite(retryAfterSeconds)
            ? retryAfterSeconds * 1000
            : 30_000 * (attempt + 1);

        console.warn(`TheCocktailDB rate limit reached; retrying in ${Math.ceil(delayMs / 1000)} seconds`);
        await wait(delayMs);
    }

    throw new Error('TheCocktailDB rate limit retries exhausted');
}

async function getDrinksByType(alcoholic: boolean): Promise<ExternalDrink[]> {
    const type = alcoholic ? 'Alcoholic' : 'Non_Alcoholic';

    const url = `https://www.thecocktaildb.com/api/json/v1/1/filter.php?a=${type}`;

    const response = await fetchCocktailDb(url);

    if (!response.ok) {
        throw new Error('Error getting drinks from TheCocktailDB');
    }

    const data = await response.json() as CocktailDbResponse;

    if (!data.drinks) {
        return [];
    }

    return data.drinks.map((drink) => ({
        idDrink: drink.idDrink,
        strDrink: drink.strDrink,
        strAlcoholic: alcoholic ? 'Alcoholic' : 'Non-Alcoholic',
        strDrinkThumb: drink.strDrinkThumb,
        price: getPrice(drink.idDrink)
    }));
}

export async function getDrinkIngredients(idDrink: string): Promise<DrinkIngredient[]> {
    // Space requests to stay below TheCocktailDB's rate limit.
    await wait(1_100);

    const url = `https://www.thecocktaildb.com/api/json/v1/1/lookup.php?i=${encodeURIComponent(idDrink)}`;
    const response = await fetchCocktailDb(url);

    if (!response.ok) {
        throw new Error(`TheCocktailDB returned ${response.status} for drink ${idDrink}`);
    }

    const data = await response.json() as CocktailDbFullResponse;
    const drink = data.drinks?.[0];

    if (!drink) {
        throw new Error(`TheCocktailDB has no details for drink ${idDrink}`);
    }

    const ingredients: DrinkIngredient[] = [];

    for (let index = 1; index <= 15; index += 1) {
        const name = drink[`strIngredient${index}`]?.trim();

        if (!name || name.toLowerCase() === 'null') {
            continue;
        }

        ingredients.push({
            name,
            image: `https://www.thecocktaildb.com/images/ingredients/${encodeURIComponent(name)}-Small.png`
        });
    }

    return ingredients;
}

export async function getAllDrinks(): Promise<ExternalDrink[]> {
    const [alcoholicDrinks, nonAlcoholicDrinks] = await Promise.all([
        getDrinksByType(true),
        getDrinksByType(false)
    ]);

    return [...alcoholicDrinks, ...nonAlcoholicDrinks];
}

// Load the complete catalogue before writing anything to MongoDB. If any
// lookup fails, the caller can keep the existing database data untouched.
export async function getAllDetailedDrinks(): Promise<DetailedExternalDrink[]> {
    const summaries = await getAllDrinks();

    if (summaries.length === 0) {
        throw new Error('No drinks received from TheCocktailDB');
    }

    const detailedDrinks: DetailedExternalDrink[] = [];

    for (const summary of summaries) {
        const ingredients = await getDrinkIngredients(summary.idDrink);

        if (ingredients.length === 0) {
            throw new Error(`No ingredients returned for drink ${summary.idDrink}`);
        }

        detailedDrinks.push({ ...summary, ingredients });
    }

    return detailedDrinks;
}
