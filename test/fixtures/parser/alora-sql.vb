Imports System.Data.SqlClient

Public Class ClaimSqlHelper
    Public Sub GenEcfBatch()
        Dim ComECF As New SqlCommand("DBO.PRC_GET_ANSI837", Con)
        reader = ComECF.ExecuteReader()
    End Sub

    Public Function RunReport() As Integer
        Dim Com As New SqlCommand("DBO.RPT_Payer_Summary", Con)
        Return CType(Com.ExecuteScalar(), Int32)
    End Function

    Public Sub SpAtApi()
        ' SP_ is not strong-by-prefix, but SqlCommand API-first still promotes.
        Dim Com As New SqlCommand("DBO.SP_Custom_ReportHelper", Con)
        Com.ExecuteNonQuery()
    End Sub

    Public Sub BodyOnlyStrong()
        ' High-signal name in a literal without a known execute callee.
        Dim leftover As String = "PRC_ORD_CleanupDraft"
        Log(leftover)
    End Sub

    Public Sub Noise()
        ' Comment-only PRC_/FN_ must not become calls-sql-strong.
        ' Historical note: PRC_LEGACY_DoNotIndex and FN_LEGACY_SkipMe.
        Dim constraint As String = "FK_Payer_Address"
        Dim spNoise As String = "SP_DoNotWeakIndex"
        Log(constraint)
        Log(spNoise)
    End Sub
End Class
