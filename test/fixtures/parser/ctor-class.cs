namespace AloraWebApp.WebUI.Infrastructure.Export
{
    public class OAExportE : IOasisExporter
    {
        public OAExportE(bool test = false)
        {
            SetDefaults();
        }

        private void SetDefaults() { }
    }

    public interface IOasisExporter { }
}
