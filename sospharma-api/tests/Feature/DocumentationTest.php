<?php

declare(strict_types=1);

use App\Commun\Securite\Role;

beforeEach(function (): void {
    $this->admin = creerCompte(Role::Admin, null, ['email' => 'admin-doc@sospharma.test']);
});

it('ouvre la documentation à un admin avec ses identifiants', function (): void {
    $this->withBasicAuth('admin-doc@sospharma.test', 'Mot-de-passe-test-1')->get('/docs/api')->assertOk();
});

it('refuse la documentation à un compte qui n\'est pas admin', function (): void {
    creerCompte(Role::EditeurVille, creerAbidjan(), ['email' => 'editeur-doc@sospharma.test']);

    $this->withBasicAuth('editeur-doc@sospharma.test', 'Mot-de-passe-test-1')->get('/docs/api')->assertForbidden();
});

it('bloque les essais de mot de passe après la limite, même avec le bon mot de passe', function (): void {
    for ($i = 0; $i < 5; $i++) {
        $this->withBasicAuth('admin-doc@sospharma.test', 'faux-'.$i)->get('/docs/api')->assertUnauthorized();
    }

    $this->withBasicAuth('admin-doc@sospharma.test', 'Mot-de-passe-test-1')->get('/docs/api')
        ->assertStatus(429)->assertHeader('Retry-After');
});

it('ne compte pas l\'ouverture sans identifiants comme un essai', function (): void {
    for ($i = 0; $i < 6; $i++) {
        $this->get('/docs/api')->assertUnauthorized();
    }

    $this->withBasicAuth('admin-doc@sospharma.test', 'Mot-de-passe-test-1')->get('/docs/api')->assertOk();
});
