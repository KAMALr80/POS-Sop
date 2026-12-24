<?php

namespace App\Http\Controllers;

use App\Services\AdminService;
use App\Services\BackupService;
use App\Services\CashService;
use App\Services\Core;
use App\Services\ReportService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Cash register, expenses, reports, settings, staff and backup. */
class ShopController extends Controller
{
    public function shift(Request $request): JsonResponse
    {
        return response()->json(CashService::shift($this->user($request)));
    }

    public function openShift(Request $request): JsonResponse
    {
        return $this->tx(fn () => CashService::open($this->user($request), $this->body($request)));
    }

    public function closeShift(Request $request): JsonResponse
    {
        return $this->tx(fn () => CashService::close($this->user($request), $this->body($request)));
    }

    public function expenses(Request $request): JsonResponse
    {
        return response()->json(CashService::expenses($this->user($request), $request->query()));
    }

    public function storeExpense(Request $request): JsonResponse
    {
        return $this->tx(fn () => CashService::addExpense($this->user($request), $this->body($request)));
    }

    public function deleteExpense(Request $request, int $expense): JsonResponse
    {
        return $this->tx(fn () => CashService::deleteExpense($this->user($request), $expense));
    }

    public function report(Request $request): JsonResponse
    {
        return response()->json(ReportService::report($request->query()));
    }

    public function analytics(Request $request): JsonResponse
    {
        return response()->json(ReportService::analytics($request->query()));
    }

    public function daybook(Request $request): JsonResponse
    {
        return response()->json(ReportService::daybook($request->query()));
    }

    public function dashboard(Request $request): JsonResponse
    {
        return response()->json(ReportService::dashboard($request->query()));
    }

    public function reorder(): JsonResponse
    {
        return response()->json(ReportService::reorder());
    }

    public function expiring(): JsonResponse
    {
        return response()->json(ReportService::expiring());
    }

    public function clearExpiry(int $line): JsonResponse
    {
        return $this->tx(fn () => ReportService::expiryClear($line));
    }

    public function audit(): JsonResponse
    {
        return response()->json(ReportService::audit());
    }

    public function settings(): JsonResponse
    {
        return response()->json(Core::shopSettings());
    }

    public function saveSettings(Request $request): JsonResponse
    {
        return $this->tx(fn () => AdminService::saveSettings($this->user($request), $this->body($request)));
    }

    public function users(): JsonResponse
    {
        return response()->json(AdminService::users());
    }

    public function storeUser(Request $request): JsonResponse
    {
        $data = $this->body($request);

        return $this->tx(fn () => AdminService::saveUser($this->user($request), $data));
    }

    public function updateUser(Request $request, int $user): JsonResponse
    {
        return $this->tx(fn () => AdminService::saveUser($this->user($request), $this->body($request), $user));
    }

    public function backup(): BinaryFileResponse
    {
        $path = BackupService::create('manual');

        return response()->download($path, basename($path), ['Content-Type' => 'application/sql']);
    }
}
